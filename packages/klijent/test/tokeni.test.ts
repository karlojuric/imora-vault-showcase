// Servisni tokeni kroz klijent (ADR-0009): Ana napravi token za radnika, radnik čita sef bez lozinke.
// Uključuje napad zlonamjernog poslužitelja koji tokenu podmetne svoj ključ sefa.
import type { AddressInfo } from 'node:net';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import {
  generirajParKljuceva,
  hashTajneTokena,
  procitajServisniToken,
  zakljucajKljucSefa,
} from '@imora/crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GreskaApi, Imora, procitajSefTokenom } from '../src';

const BAZA = 'imora_test_klijent';
const dostupna = await bazaDostupna(BAZA);
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

describe.skipIf(!dostupna)('servisni tokeni', () => {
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

  const osoba = async (email: string) => {
    const k = new Imora({ adresa });
    const sk = await k.registriraj(email, `${email}-lozinka`);
    await k.prijavi(email, `${email}-lozinka`, sk);
    return k;
  };

  /** Ana ima sef Produkcija (GymApp) s jednom tajnom i Marka u organizaciji. */
  const pocetak = async () => {
    const ana = await osoba('ana@imora.hr');
    const marko = await osoba('marko@imora.hr');
    const org = await ana.novaOrganizacija('Imora d.o.o.');
    await ana.dodajClanaOrganizacije(org.id, 'marko@imora.hr');
    const projekt = await ana.noviProjekt(org.id, 'GymApp');
    const sefId = await ana.noviSef(projekt.id, 'Radnik');
    const { sadrzaj, verzija } = await ana.otvoriSef(sefId);
    sadrzaj.stavke.push({
      naziv: 'DB_URL',
      vrijednost: 'postgres://KANARINAC',
      izmijenjeno: '2026-12-05',
    });
    await ana.spremiSef(sefId, sadrzaj, verzija);
    return { ana, marko, org, projekt, sefId };
  };

  it('radnik čita tokenom; poslužitelj zna samo javni ključ i hash, dnevnik bilježi token', async () => {
    const { ana, org, sefId } = await pocetak();
    const { id, zapis } = await ana.napraviToken(sefId, 'radnik na poslužitelju');
    expect(zapis.startsWith('imora_st_')).toBe(true);

    const r = await procitajSefTokenom(adresa, zapis);
    expect(r.sadrzaj.stavke[0]?.vrijednost).toBe('postgres://KANARINAC');

    // u bazi nema ni zapisa, ni tajne, ni privatnog ključa tokena: samo javni ključ i hash tajne
    const tk = procitajServisniToken(zapis);
    const [red] = await t.db.execute<{ j: Buffer; h: Buffer; sve: string }>(
      sql`select javni_kljuc j, hash_tajne h, row_to_json(s)::text sve from servisni_token s where id = ${id}`,
    );
    expect(Buffer.from(red?.j ?? []).equals(Buffer.from(tk.javni))).toBe(true);
    expect(Buffer.from(red?.h ?? []).equals(Buffer.from(hashTajneTokena(tk.tajna)))).toBe(true);
    for (const tajno of [tk.privatni, tk.tajna])
      expect(red?.sve.includes(Buffer.from(tajno).toString('hex'))).toBe(false);

    const [popis] = await ana.tokeniSefa(sefId);
    expect(popis?.zadnjaUpotreba).not.toBeNull();
    const dnevnik = await ana.dnevnikOrganizacije(org.id);
    expect(dnevnik.map((u) => u.radnja).slice(0, 2)).toEqual(['citanje_tokenom', 'izrada_tokena']);
    expect(dnevnik[0]?.token).toEqual({ id, naziv: 'radnik na poslužitelju' });
  });

  it('kriva tajna, istekli rok ili opozvan token: 401 i ništa od sadržaja', async () => {
    const { ana, sefId } = await pocetak();
    const { id, zapis } = await ana.napraviToken(sefId, 'CI');
    // isti id, druga tajna: kao da je netko pogodio id tokena
    const tudi = (await ana.napraviToken(sefId, 'drugi')).zapis;
    const krivi = await fetch(`${adresa}/token/sef`, {
      headers: { 'x-imora-token': `${id}.${tudi.slice(-43)}` },
    });
    expect(krivi.status).toBe(401);
    expect((await fetch(`${adresa}/token/sef`)).status).toBe(401);

    await t.db.execute(
      sql`update servisni_token set istjece = now() - interval '1 minute' where id = ${id}`,
    );
    await expect(procitajSefTokenom(adresa, zapis)).rejects.toBeInstanceOf(GreskaApi);

    const drugi = await ana.napraviToken(sefId, 'treći');
    await ana.opozoviToken(sefId, drugi.id);
    await expect(procitajSefTokenom(adresa, drugi.zapis)).rejects.toThrow(/ne vrijedi/);
  });

  it('samo administrator pravi i vidi tokene', async () => {
    const { ana, marko, projekt, sefId } = await pocetak();
    const markoId = (await ana.osoba({ email: 'marko@imora.hr' })).userId;
    await ana.potvrdiOsobu(await ana.osoba({ userId: markoId }));
    await ana.dodajUSef(sefId, markoId, 'pisanje');
    await marko.potvrdiOsobu(await marko.osoba({ email: 'ana@imora.hr' }));
    await marko.sefovi(projekt.id);
    await expect(marko.napraviToken(sefId, 'moj')).rejects.toMatchObject({ status: 403 });
    await expect(marko.tokeniSefa(sefId)).rejects.toMatchObject({ status: 403 });
  });

  it('opoziv u sefu briše tokene: imaju stari ključ, a novi im se ne može sigurno dati', async () => {
    const { ana, sefId } = await pocetak();
    const markoId = (await ana.osoba({ email: 'marko@imora.hr' })).userId;
    await ana.potvrdiOsobu(await ana.osoba({ userId: markoId }));
    await ana.dodajUSef(sefId, markoId, 'citanje');
    const { zapis } = await ana.napraviToken(sefId, 'radnik');
    await ana.opozovi(sefId, [markoId]);
    await expect(procitajSefTokenom(adresa, zapis)).rejects.toThrow(/ne vrijedi/);
    expect(await ana.tokeniSefa(sefId)).toEqual([]);
    expect((await ana.dnevnikSefa(sefId)).some((u) => u.radnja === 'opoziv_tokena')).toBe(true);
  });

  it('napad: poslužitelj tokenu podmetne svoj ključ sefa → stroj odbija, ne čita lažne tajne', async () => {
    const { ana, sefId } = await pocetak();
    const { id, zapis } = await ana.napraviToken(sefId, 'radnik');
    // poslužitelj zna javni ključ tokena, pa mu može zaključati SVOJ ključ, ali svojim, a ne Aninim privatnim ključem
    const napadac = generirajParKljuceva();
    const lazni = zakljucajKljucSefa(
      new Uint8Array(32).fill(7),
      procitajServisniToken(zapis).javni,
      napadac.privateKey,
    );
    await t.db.execute(
      sql`update servisni_token set zakljucani_kljuc = ${Buffer.from(lazni)} where id = ${id}`,
    );
    await expect(procitajSefTokenom(adresa, zapis)).rejects.toThrow(/nije zaključao administrator/);
  });
});
