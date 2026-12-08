// Rad bez mreže: kopija na disku su samo šifrati, a otvara se istim provjerama kao na mreži.
import type { AddressInfo } from 'node:net';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import { izBase64, uBase64 } from '@imora/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Imora } from '../src';

const BAZA = 'imora_test_klijent';
const dostupna = await bazaDostupna(BAZA);
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

describe.skipIf(!dostupna)('rad bez mreže', () => {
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

  const pocetak = async () => {
    const ana = new Imora({ adresa });
    const sk = await ana.registriraj('ana@imora.hr', 'ana-lozinka');
    await ana.prijavi('ana@imora.hr', 'ana-lozinka', sk);
    const org = await ana.novaOrganizacija('Imora d.o.o.');
    const projekt = await ana.noviProjekt(org.id, 'GymApp');
    const sefId = await ana.noviSef(projekt.id, 'Razvoj');
    await ana.spremiSef(
      sefId,
      { stavke: [{ naziv: 'API', vrijednost: 'KANARINAC', izmijenjeno: '2026-12-05' }] },
      1,
    );
    await ana.sefovi(projekt.id);
    await ana.otvoriSef(sefId);
    return { ana, sk, sefId };
  };

  it('kopija i podaci za prijavu nemaju ništa čitljivo; otvara ih lozinka bez poslužitelja', async () => {
    const { ana, sk, sefId } = await pocetak();
    const kopija = ana.zapisZaOffline(sefId);
    const racun = ana.offlineRacun();
    if (!kopija || !racun) throw new Error('nema kopije');
    const tekst = JSON.stringify({ kopija, racun });
    expect(tekst).not.toContain('KANARINAC');
    expect(tekst).not.toContain('Razvoj'); // i naziv sefa je šifriran

    // novi klijent s fetchom koji uvijek pada: sve se radi lokalno
    const bezMreze = new Imora({
      adresa,
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    });
    await expect(bezMreze.prijaviOffline(racun, 'kriva', sk)).rejects.toThrow(/Kriva lozinka/);
    await bezMreze.prijaviOffline(racun, 'ana-lozinka', sk);
    const r = await bezMreze.otvoriOffline(kopija);
    expect(r.naziv).toBe('Razvoj');
    expect(r.sadrzaj.stavke[0]?.vrijednost).toBe('KANARINAC');
  });

  it('izmijenjena kopija (bajt, verzija ili tuđi pošiljatelj): greška, ne krive tajne', async () => {
    const { ana, sefId } = await pocetak();
    const kopija = ana.zapisZaOffline(sefId);
    if (!kopija) throw new Error('nema kopije');
    const paket = izBase64(kopija.paket);
    paket[paket.length - 5] = (paket[paket.length - 5] ?? 0) ^ 1;
    await expect(ana.otvoriOffline({ ...kopija, paket: uBase64(paket) })).rejects.toThrow();
    // vraćanje na drugu verziju: AD se ne slaže (ADR-0003)
    await expect(ana.otvoriOffline({ ...kopija, verzija: kopija.verzija + 1 })).rejects.toThrow();
    // "ključ ti je dao netko drugi", a njegov ključ nije provjeren na ovom uređaju
    const tudi = uBase64(crypto.getRandomValues(new Uint8Array(16)));
    await expect(ana.otvoriOffline({ ...kopija, dodao: tudi })).rejects.toThrow(/nije provjeren/);
  });
});
