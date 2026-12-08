// Napad vraćanja na staru verziju (prijetnja T2, ADR-0003): zlonamjerni poslužitelj klijentu pošalje
// stariju, ali valjanu verziju sefa, npr. s lozinkom baze od prije rotacije. AD to ne otkriva jer je paket
// stvarno postojao pod tim brojem; otkriva ga zapamćena najviša verzija.
import type { AddressInfo } from 'node:net';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Imora, MemorijskeVerzije, StarijaVerzija } from '../src';

const BAZA = 'imora_test_klijent';
const dostupna = await bazaDostupna(BAZA);
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

const stavka = (vrijednost: string) => ({
  stavke: [{ naziv: 'DATABASE_URL', vrijednost, izmijenjeno: '2026-12-07' }],
});

describe.skipIf(!dostupna)('napad vraćanja na staru verziju', () => {
  let t: Awaited<ReturnType<typeof pripremiAplikaciju>>;
  let adresa: string;
  beforeAll(async () => {
    t = await pripremiAplikaciju(1000, BAZA);
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    adresa = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await t.zatvori();
  });
  beforeEach(async () => {
    await t.isprazni();
  });

  /**
   * "Zlonamjerni poslužitelj": pravi API, ali fetch koji zapamti odgovor sa sadržajem sefa i, kad mu se kaže,
   * umjesto novog vrati taj stari. To je točno ono što bi mogao poslužitelj koji čuva stare šifrate.
   */
  const zlonamjerniFetch = () => {
    const stanje = { snimi: false, podmetni: false, snimljeno: undefined as string | undefined };
    const f = (async (ulaz: string | URL | Request, opcije?: RequestInit) => {
      const url = String(ulaz);
      const sadrzaj = /\/sefovi\/[^/]+\/sadrzaj$/.test(url) && (opcije?.method ?? 'GET') === 'GET';
      if (sadrzaj && stanje.podmetni && stanje.snimljeno)
        return new Response(stanje.snimljeno, { headers: { 'content-type': 'application/json' } });
      const odgovor = await fetch(ulaz, opcije);
      if (sadrzaj && stanje.snimi) stanje.snimljeno = await odgovor.clone().text();
      return odgovor;
    }) as typeof fetch;
    return { f, stanje };
  };

  const pripremi = async (fetchKlijenta: typeof fetch, verzije = new MemorijskeVerzije()) => {
    const ana = new Imora({ adresa, fetch: fetchKlijenta, zapamceneVerzije: verzije });
    const sk = await ana.registriraj('ana@imora.hr', 'ana-lozinka');
    await ana.prijavi('ana@imora.hr', 'ana-lozinka', sk);
    const org = await ana.novaOrganizacija('Imora d.o.o.');
    const projekt = await ana.noviProjekt(org.id, 'GymApp');
    const sefId = await ana.noviSef(projekt.id, 'Produkcija');
    await ana.sefovi(projekt.id);
    return { ana, sefId, sk, projektId: projekt.id };
  };

  it('poslužitelj vrati staru verziju nakon rotacije lozinke → klijent ne otvara sef', async () => {
    const { f, stanje } = zlonamjerniFetch();
    const { ana, sefId } = await pripremi(f);
    await ana.spremiSef(sefId, stavka('postgres://stara-lozinka'), 1);

    stanje.snimi = true;
    expect((await ana.otvoriSef(sefId)).verzija).toBe(2); // poslužitelj snimi verziju 2
    stanje.snimi = false;

    await ana.spremiSef(sefId, stavka('postgres://nova-lozinka'), 2); // rotacija: verzija 3
    expect((await ana.otvoriSef(sefId)).sadrzaj.stavke[0]?.vrijednost).toBe(
      'postgres://nova-lozinka',
    );

    stanje.podmetni = true; // napad: poslužitelj šalje verziju 2 sa starom lozinkom
    const g = await ana.otvoriSef(sefId).catch((e: unknown) => e);
    expect(g).toBeInstanceOf(StarijaVerzija);
    expect(g).toMatchObject({ dobivena: 2, zapamcena: 3 });
  });

  it('zaštita vrijedi i za novi klijent na istom uređaju (zapamćeno izvan memorije klijenta)', async () => {
    const { f, stanje } = zlonamjerniFetch();
    const uredaj = new MemorijskeVerzije(); // u CLI-ju datoteka ~/.imora/verzije-sefova.json
    const { ana, sefId, sk, projektId } = await pripremi(f, uredaj);
    stanje.snimi = true;
    await ana.otvoriSef(sefId); // verzija 1
    stanje.snimi = false;
    await ana.spremiSef(sefId, stavka('nova'), 1);
    ana.odjavi();

    // sutra: nova naredba, novi klijent, ista zapamćena verzija
    const opet = new Imora({ adresa, fetch: f, zapamceneVerzije: uredaj });
    await opet.prijavi('ana@imora.hr', 'ana-lozinka', sk);
    await opet.sefovi(projektId);
    stanje.podmetni = true;
    await expect(opet.otvoriSef(sefId)).rejects.toBeInstanceOf(StarijaVerzija);
  });

  it('svjesno prihvaćanje (Vault vraćen iz sigurnosne kopije): nakon zaboravi se sef otvara', async () => {
    const { f, stanje } = zlonamjerniFetch();
    const verzije = new MemorijskeVerzije();
    const { ana, sefId } = await pripremi(f, verzije);
    stanje.snimi = true;
    await ana.otvoriSef(sefId);
    stanje.snimi = false;
    await ana.spremiSef(sefId, stavka('nova'), 1);
    stanje.podmetni = true;
    await expect(ana.otvoriSef(sefId)).rejects.toBeInstanceOf(StarijaVerzija);

    await verzije.zaboravi(sefId);
    expect((await ana.otvoriSef(sefId)).verzija).toBe(1);
  });

  it('obični rad bez napada: ista i novija verzija prolaze', async () => {
    const { f } = zlonamjerniFetch();
    const { ana, sefId } = await pripremi(f);
    expect((await ana.otvoriSef(sefId)).verzija).toBe(1);
    expect((await ana.otvoriSef(sefId)).verzija).toBe(1);
    await ana.spremiSef(sefId, stavka('x'), 1);
    expect((await ana.otvoriSef(sefId)).verzija).toBe(2);
  });
});
