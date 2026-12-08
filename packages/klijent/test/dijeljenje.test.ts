// Dijeljenje i opoziv kroz klijent, uključujući dva napada zlonamjernog poslužitelja iz ADR-0002.
import type { AddressInfo } from 'node:net';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import { generirajParKljuceva } from '@imora/crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Imora, NijeProvjeren } from '../src';

const BAZA = 'imora_test_klijent';
const dostupna = await bazaDostupna(BAZA);
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

describe.skipIf(!dostupna)('dijeljenje i opoziv kroz klijent', () => {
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

  const secretKeys = new Map<string, Uint8Array>(); // Secret Key svake osobe, kao komplet za hitne slučajeve
  const osoba = async (email: string) => {
    const klijent = new Imora({ adresa });
    const sk = await klijent.registriraj(email, `${email}-lozinka`);
    secretKeys.set(email, sk);
    await klijent.prijavi(email, `${email}-lozinka`, sk);
    return klijent;
  };

  /** Ana, Marko i Ivan u Imori; Ana ima sef Produkcija s jednom tajnom. */
  const pocetak = async () => {
    const ana = await osoba('ana@imora.hr');
    const marko = await osoba('marko@imora.hr');
    const ivan = await osoba('ivan@imora.hr');
    const org = await ana.novaOrganizacija('Imora d.o.o.');
    await ana.dodajClanaOrganizacije(org.id, 'marko@imora.hr');
    await ana.dodajClanaOrganizacije(org.id, 'ivan@imora.hr');
    const projekt = await ana.noviProjekt(org.id, 'GymApp');
    const sefId = await ana.noviSef(projekt.id, 'Produkcija');
    const { sadrzaj, verzija } = await ana.otvoriSef(sefId);
    sadrzaj.stavke.push({
      naziv: 'DATABASE_URL',
      vrijednost: 'postgres://tajno',
      izmijenjeno: '2026-12-05',
    });
    await ana.spremiSef(sefId, sadrzaj, verzija);
    return { ana, marko, ivan, org, projekt, sefId };
  };

  /** Ana i Marko usporede sigurnosni broj (isti s obje strane) i oboje potvrde. */
  const upoznaj = async (a: Imora, b: Imora, emailA: string, emailB: string) => {
    const kodA = await a.osoba({ email: emailB });
    const kodB = await b.osoba({ email: emailA });
    expect(kodA.sigurnosniBroj).toBe(kodB.sigurnosniBroj);
    expect(kodA.sigurnosniBroj).toMatch(/^([0-9a-f]{4} ){7}[0-9a-f]{4}$/);
    await a.potvrdiOsobu(kodA);
    await b.potvrdiOsobu(kodB);
    return kodA.userId;
  };

  it('dodavanje traži provjeren ključ; Marko otvara sef tek kad provjeri Anu', async () => {
    const { ana, marko, projekt, sefId } = await pocetak();
    const m = await ana.osoba({ email: 'marko@imora.hr' });
    expect(m.stanje).toBe('novi');
    await expect(ana.dodajUSef(sefId, m.userId, 'citanje')).rejects.toBeInstanceOf(NijeProvjeren);

    await ana.potvrdiOsobu(m); // Ana je usporedila broj
    await ana.dodajUSef(sefId, m.userId, 'citanje');

    // Marko još nije provjerio Anu: sef vidi, ali ga ne otvara
    const [zakljucan] = await marko.sefovi(projekt.id);
    expect(zakljucan).toMatchObject({ naziv: null, uloga: 'citanje' });
    const a = await marko.osoba({ userId: zakljucan?.posiljatelj ?? '' });
    expect(a.email).toBe('ana@imora.hr');
    expect(a.sigurnosniBroj).toBe(m.sigurnosniBroj);
    await marko.potvrdiOsobu(a);

    const [otvoren] = await marko.sefovi(projekt.id);
    expect(otvoren?.naziv).toBe('Produkcija');
    expect((await marko.otvoriSef(sefId)).sadrzaj.stavke[0]?.vrijednost).toBe('postgres://tajno');
  });

  it('napad S2: poslužitelj podmetne drugi Markov ključ → stanje "promijenjen", Ana ne dijeli', async () => {
    const { ana, marko, sefId } = await pocetak();
    const markoId = await upoznaj(ana, marko, 'ana@imora.hr', 'marko@imora.hr');
    // zlonamjerni poslužitelj zamijeni Markov javni ključ svojim
    const napadac = generirajParKljuceva();
    await t.db.execute(
      sql`update korisnik set javni_kljuc = ${Buffer.from(napadac.publicKey)} where email = 'marko@imora.hr'`,
    );
    const m = await ana.osoba({ email: 'marko@imora.hr' });
    expect(m.stanje).toBe('promijenjen');
    await expect(ana.dodajUSef(sefId, markoId, 'citanje')).rejects.toBeInstanceOf(NijeProvjeren);
  });

  it('napad S3: poslužitelj Marku podmetne svoj ključ sefa "od Ane" → Marko ga ne otvara', async () => {
    const { ana, marko, projekt, sefId } = await pocetak();
    const markoId = await upoznaj(ana, marko, 'ana@imora.hr', 'marko@imora.hr');
    await ana.dodajUSef(sefId, markoId, 'pisanje');
    // poslužitelj zamijeni Markov zaključani ključ onim koji je sam napravio (ključ sefa koji poslužitelj zna)
    const lazni = new Uint8Array(73).fill(9);
    await t.db.execute(sql`update clanstvo_sefa set zakljucani_kljuc = ${Buffer.from(lazni)} where sef_id = ${sefId}
      and korisnik_id = ${Buffer.from(markoId, 'hex')}`);
    const [s] = await marko.sefovi(projekt.id);
    expect(s?.naziv).toBeNull(); // ne otvara se Aninim provjerenim ključem, pa Marko u njega ništa ne sprema
  });

  it('opoziv: Ivan izlazi, Marko i dalje čita, Ivan više ne može', async () => {
    const { ana, marko, ivan, projekt, sefId } = await pocetak();
    const markoId = await upoznaj(ana, marko, 'ana@imora.hr', 'marko@imora.hr');
    const ivanId = await upoznaj(ana, ivan, 'ana@imora.hr', 'ivan@imora.hr');
    await ana.dodajUSef(sefId, markoId, 'pisanje');
    await ana.dodajUSef(sefId, ivanId, 'citanje');
    await ivan.sefovi(projekt.id);
    expect((await ivan.otvoriSef(sefId)).sadrzaj.stavke).toHaveLength(1);

    const verzija = await ana.opozovi(sefId, [ivanId]);
    expect(verzija).toBe(3);
    expect((await ana.clanoviSefa(sefId)).map((c) => c.email).sort()).toEqual([
      'ana@imora.hr',
      'marko@imora.hr',
    ]);

    await marko.sefovi(projekt.id);
    expect((await marko.otvoriSef(sefId)).sadrzaj.stavke[0]?.naziv).toBe('DATABASE_URL');
    await expect(ivan.otvoriSef(sefId)).rejects.toMatchObject({ status: 404 });
    // Ana nakon opoziva normalno sprema dalje novim ključem
    const o = await ana.otvoriSef(sefId);
    expect(await ana.spremiSef(sefId, o.sadrzaj, o.verzija)).toBe(4);
  });

  it('dnevnik: klijent dopiše naziv sefa koji poslužitelj ne zna; vidi se koga je tko opozvao', async () => {
    const { ana, marko, ivan, org, projekt, sefId } = await pocetak();
    const ivanId = await upoznaj(ana, ivan, 'ana@imora.hr', 'ivan@imora.hr');
    await upoznaj(ana, marko, 'ana@imora.hr', 'marko@imora.hr');
    await ana.dodajUSef(sefId, ivanId, 'citanje');
    await ivan.sefovi(projekt.id);
    await ivan.otvoriSef(sefId);
    await ana.opozovi(sefId, [ivanId]);

    // novi uređaj: Ana još nije otvorila nijedan sef, pa klijent sam učita nazive
    const novi = new Imora({ adresa });
    await novi.prijavi(
      'ana@imora.hr',
      'ana@imora.hr-lozinka',
      secretKeys.get('ana@imora.hr') as Uint8Array,
    );
    const upisi = await novi.dnevnikOrganizacije(org.id);
    expect(upisi[0]).toMatchObject({
      radnja: 'opoziv_clana',
      tko: 'ana@imora.hr',
      cilj: 'ivan@imora.hr',
      sef: { id: sefId, naziv: 'Produkcija' },
      verzija: 3,
    });
    // čitao je i Ivan (Ana također: za spremanje i opoziv sef se prvo otvori)
    expect(upisi.some((u) => u.radnja === 'citanje_sefa' && u.tko === 'ivan@imora.hr')).toBe(true);

    const zaSef = await ana.dnevnikSefa(sefId, { korisnik: ivanId });
    expect(zaSef.map((u) => u.radnja)).toEqual(['citanje_sefa']);
    // Ivan više nije u sefu: ni dnevnik ne vidi
    await expect(ivan.dnevnikSefa(sefId)).rejects.toMatchObject({ status: 404 });
  });

  it('opoziv s novog uređaja odbija dok preostali član nije provjeren', async () => {
    const { ana, marko, ivan, projekt, sefId } = await pocetak();
    const markoId = await upoznaj(ana, marko, 'ana@imora.hr', 'marko@imora.hr');
    const ivanId = await upoznaj(ana, ivan, 'ana@imora.hr', 'ivan@imora.hr');
    await ana.dodajUSef(sefId, markoId, 'pisanje');
    await ana.dodajUSef(sefId, ivanId, 'citanje');

    // Ana se prijavi na novom uređaju: zapamćenih ključeva još nema
    const sk = secretKeys.get('ana@imora.hr') ?? new Uint8Array();
    const anaNova = new Imora({ adresa });
    await anaNova.prijavi('ana@imora.hr', 'ana@imora.hr-lozinka', sk);
    await anaNova.sefovi(projekt.id);
    const greska = await anaNova.opozovi(sefId, [ivanId]).catch((g) => g);
    expect(greska).toBeInstanceOf(NijeProvjeren);
    expect((greska as NijeProvjeren).osoba.email).toBe('marko@imora.hr');

    await anaNova.potvrdiOsobu((greska as NijeProvjeren).osoba);
    await expect(anaNova.opozovi(sefId, [ivanId])).resolves.toBe(3);
  });
});
