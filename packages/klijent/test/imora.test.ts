// Klijent od kraja do kraja protiv pravog poslužitelja preko HTTP-a: isto što radi web i što će raditi CLI.
import type { AddressInfo } from 'node:net';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GreskaApi, Imora, Sukob } from '../src';

const BAZA = 'imora_test_klijent';
const dostupna = await bazaDostupna(BAZA);
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

describe.skipIf(!dostupna)('klijent Imora', () => {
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

  /** Ana se registrira na laptopu i prijavi. */
  const ana = async () => {
    const laptop = new Imora({ adresa });
    const secretKey = await laptop.registriraj('ana@imora.hr', 'Ana-lozinka-1');
    await laptop.prijavi('ana@imora.hr', 'Ana-lozinka-1', secretKey);
    return { laptop, secretKey };
  };

  it('registracija, prijava i odjava', async () => {
    const { laptop } = await ana();
    expect(laptop.prijavljen).toBe(true);
    expect(laptop.email).toBe('ana@imora.hr');
    laptop.odjavi();
    expect(laptop.prijavljen).toBe(false);
    await expect(laptop.organizacije()).rejects.toBeInstanceOf(GreskaApi);
  });

  it('bez pravog Secret Keya nema prijave (S1, ADR-0001)', async () => {
    await ana();
    const haker = new Imora({ adresa });
    const krivi = crypto.getRandomValues(new Uint8Array(32));
    await expect(haker.prijavi('ana@imora.hr', 'Ana-lozinka-1', krivi)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('sef od početka do kraja: novi sef, unos, izmjena i brisanje tajne, s drugog uređaja isto', async () => {
    const { laptop, secretKey } = await ana();
    const org = await laptop.novaOrganizacija('Imora d.o.o.');
    const projekt = await laptop.noviProjekt(org.id, 'GymApp');
    const sefId = await laptop.noviSef(projekt.id, 'Produkcija');

    // unos
    let { sadrzaj, verzija } = await laptop.otvoriSef(sefId);
    expect(sadrzaj.stavke).toEqual([]);
    sadrzaj.stavke.push({
      naziv: 'DATABASE_URL',
      vrijednost: 'postgres://KANARINAC',
      izmijenjeno: '2026-12-05',
    });
    sadrzaj.stavke.push({
      naziv: 'STRIPE_KEY',
      vrijednost: 'sk_test_1',
      izmijenjeno: '2026-12-05',
    });
    verzija = await laptop.spremiSef(sefId, sadrzaj, verzija);
    expect(verzija).toBe(2);

    // izmjena i brisanje
    ({ sadrzaj, verzija } = await laptop.otvoriSef(sefId));
    sadrzaj.stavke = sadrzaj.stavke
      .filter((s) => s.naziv !== 'STRIPE_KEY')
      .map((s) => ({ ...s, vrijednost: 'postgres://novo' }));
    verzija = await laptop.spremiSef(sefId, sadrzaj, verzija);

    // drugi uređaj (Secret Key iz kompleta za hitne slučajeve)
    const mobitel = new Imora({ adresa });
    await mobitel.prijavi('ana@imora.hr', 'Ana-lozinka-1', secretKey);
    const [sef] = await mobitel.sefovi(projekt.id);
    expect(sef).toMatchObject({
      id: sefId,
      naziv: 'Produkcija',
      uloga: 'administrator',
      verzija: 3,
    });
    const naMobitelu = await mobitel.otvoriSef(sefId);
    expect(naMobitelu.sadrzaj.stavke).toEqual([
      { naziv: 'DATABASE_URL', vrijednost: 'postgres://novo', izmijenjeno: '2026-12-05' },
    ]);

    // poslužitelj ništa od toga nije vidio
    for (const b of t.pohrana.objekti.values())
      expect(Buffer.from(b).includes('postgres://')).toBe(false);
  });

  it('dva uređaja spremaju istu verziju: drugi dobije Sukob, ništa se ne prepiše', async () => {
    const { laptop, secretKey } = await ana();
    const org = await laptop.novaOrganizacija('Imora d.o.o.');
    const projekt = await laptop.noviProjekt(org.id, 'GymApp');
    const sefId = await laptop.noviSef(projekt.id, 'Produkcija');
    const mobitel = new Imora({ adresa });
    await mobitel.prijavi('ana@imora.hr', 'Ana-lozinka-1', secretKey);
    await mobitel.sefovi(projekt.id);

    const a = await laptop.otvoriSef(sefId);
    const b = await mobitel.otvoriSef(sefId);
    a.sadrzaj.stavke.push({ naziv: 'S laptopa', vrijednost: '1', izmijenjeno: '2026-12-05' });
    b.sadrzaj.stavke.push({ naziv: 'S mobitela', vrijednost: '2', izmijenjeno: '2026-12-05' });
    await laptop.spremiSef(sefId, a.sadrzaj, a.verzija);
    await expect(mobitel.spremiSef(sefId, b.sadrzaj, b.verzija)).rejects.toBeInstanceOf(Sukob);
    expect((await mobitel.otvoriSef(sefId)).sadrzaj.stavke.map((s) => s.naziv)).toEqual([
      'S laptopa',
    ]);
  });

  it('preimenovanje i brisanje sefa', async () => {
    const { laptop } = await ana();
    const org = await laptop.novaOrganizacija('Imora d.o.o.');
    const projekt = await laptop.noviProjekt(org.id, 'GymApp');
    const sefId = await laptop.noviSef(projekt.id, 'Produkcija');
    await laptop.preimenujSef(sefId, 'Produkcija EU');
    expect((await laptop.sefovi(projekt.id))[0]?.naziv).toBe('Produkcija EU');
    await laptop.obrisiSef(sefId);
    expect(await laptop.sefovi(projekt.id)).toEqual([]);
  });
});
