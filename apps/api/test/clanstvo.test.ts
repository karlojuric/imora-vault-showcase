// Članstvo u sefu i opoziv na poslužitelju: Ana dijeli Produkciju s Markom i Ivanom, a zatim Ivana opoziva.
import {
  decryptVault,
  encryptVault,
  noviKljucSefa,
  otkljucajKljucSefa,
  type SadrzajSefa,
  zakljucajKljucSefa,
  zakljucajNaziv,
} from '@imora/crypto';
import { SadrzajOdgovor, SefUPopisu, uBase64 } from '@imora/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bazaDostupna, noviKorisnik, pripremiAplikaciju } from './pomocnici';

const dostupna = await bazaDostupna();
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

const SADRZAJ: SadrzajSefa = {
  stavke: [
    { naziv: 'DATABASE_URL', vrijednost: 'postgres://KANARINAC', izmijenjeno: '2026-12-05' },
  ],
};
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

describe.skipIf(!dostupna)('članstvo u sefu i opoziv', () => {
  let t: Awaited<ReturnType<typeof pripremiAplikaciju>>;
  beforeAll(async () => {
    t = await pripremiAplikaciju();
  });
  afterAll(async () => {
    await t.zatvori();
  });
  beforeEach(async () => {
    await t.isprazni();
  });

  type Korisnik = Awaited<ReturnType<typeof noviKorisnik>>;

  /** Imora d.o.o.: Ana vlasnik, Marko i Ivan članovi; Ana ima sef Produkcija u projektu GymApp. */
  const pocetak = async () => {
    const ana = await noviKorisnik(t.app, 'ana@imora.hr');
    const marko = await noviKorisnik(t.app, 'marko@imora.hr');
    const ivan = await noviKorisnik(t.app, 'ivan@imora.hr');
    const org = (await ana.zahtjev('POST', '/organizacije', { naziv: 'Imora d.o.o.' })).json();
    for (const email of ['marko@imora.hr', 'ivan@imora.hr'])
      await ana.zahtjev('POST', `/organizacije/${org.id}/clanovi`, { email });
    const projekt = (
      await ana.zahtjev('POST', `/organizacije/${org.id}/projekti`, { naziv: 'GymApp' })
    ).json();
    const sefId = crypto.randomUUID();
    const kljuc = noviKljucSefa();
    await ana.zahtjev('POST', `/projekti/${projekt.id}/sefovi`, {
      sefId,
      nazivSifrat: uBase64(zakljucajNaziv('Produkcija', kljuc, sefId)),
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, ana.par.publicKey, ana.par.privateKey)),
      paket: uBase64(encryptVault(SADRZAJ, kljuc, { vaultId: sefId, verzija: 1 })),
    });
    return { ana, marko, ivan, org, projekt, sefId, kljuc };
  };

  /** Administrator zaključa ključ sefa za primatelja: crypto_box(primateljev javni, moj privatni). */
  const dodaj = (adm: Korisnik, prim: Korisnik, sefId: string, kljuc: Uint8Array, uloga: string) =>
    adm.zahtjev('POST', `/sefovi/${sefId}/clanovi`, {
      userId: uBase64(prim.userId),
      uloga,
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, prim.par.publicKey, adm.par.privateKey)),
    });

  it('javni ključ: vidim samo osobe iz svojih organizacija', async () => {
    const { ana, marko } = await pocetak();
    const odg = await ana.zahtjev('GET', '/korisnici/javni-kljuc?email=marko@imora.hr');
    expect(odg.json().javniKljuc).toBe(uBase64(marko.par.publicKey));
    expect(
      (await ana.zahtjev('GET', `/korisnici/javni-kljuc?userId=${hex(marko.userId)}`)).statusCode,
    ).toBe(200);
    await noviKorisnik(t.app, 'stranac@drugi.hr');
    const stranac = await ana.zahtjev('GET', '/korisnici/javni-kljuc?email=stranac@drugi.hr');
    const nitko = await ana.zahtjev('GET', '/korisnici/javni-kljuc?email=nitko@nigdje.hr');
    expect(stranac.statusCode).toBe(404);
    // isti odgovor za "ima račun, ali nije u mojoj organizaciji" i "nema računa": nema nabrajanja korisnika
    expect(stranac.json()).toEqual(nitko.json());
    expect(stranac.json().greska).toMatch(/nije član ove organizacije/);
  });

  it('Ana doda Marka (čitanje): Marko vidi sef, otvori ključ Aninim javnim ključem i čita, ali ne piše', async () => {
    const { ana, marko, projekt, sefId, kljuc } = await pocetak();
    expect((await dodaj(ana, marko, sefId, kljuc, 'citanje')).statusCode).toBe(201);

    const [s] = SefUPopisu.array().parse(
      (await marko.zahtjev('GET', `/projekti/${projekt.id}/sefovi`)).json(),
    );
    expect(s?.dodao).toEqual(ana.userId);
    const markovKljuc = otkljucajKljucSefa(
      s?.zakljucaniKljuc ?? new Uint8Array(),
      ana.par.publicKey,
      marko.par.privateKey,
    );
    const { verzija, paket } = SadrzajOdgovor.parse(
      (await marko.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).json(),
    );
    expect(decryptVault(paket, markovKljuc, { vaultId: sefId, verzija })).toEqual(SADRZAJ);

    const v2 = uBase64(encryptVault(SADRZAJ, markovKljuc, { vaultId: sefId, verzija: 2 }));
    expect(
      (await marko.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket: v2 }))
        .statusCode,
    ).toBe(403);
    await ana.zahtjev('PATCH', `/sefovi/${sefId}/clanovi/${hex(marko.userId)}`, {
      uloga: 'pisanje',
    });
    expect(
      (await marko.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket: v2 }))
        .statusCode,
    ).toBe(200);
  });

  it('pravila dodavanja: samo administrator, samo član organizacije, ne dvaput', async () => {
    const { ana, marko, ivan, sefId, kljuc } = await pocetak();
    await dodaj(ana, marko, sefId, kljuc, 'pisanje');
    expect((await dodaj(marko, ivan, sefId, kljuc, 'citanje')).statusCode).toBe(403); // pisanje nije administrator
    expect((await dodaj(ana, marko, sefId, kljuc, 'citanje')).statusCode).toBe(409);
    const stranac = await noviKorisnik(t.app, 'stranac@drugi.hr');
    expect((await dodaj(ana, stranac, sefId, kljuc, 'citanje')).statusCode).toBe(404);
  });

  it('sef ne smije ostati bez administratora', async () => {
    const { ana, marko, sefId, kljuc } = await pocetak();
    const ja = hex(ana.userId);
    expect(
      (await ana.zahtjev('PATCH', `/sefovi/${sefId}/clanovi/${ja}`, { uloga: 'citanje' }))
        .statusCode,
    ).toBe(409);
    await dodaj(ana, marko, sefId, kljuc, 'administrator');
    expect(
      (await ana.zahtjev('PATCH', `/sefovi/${sefId}/clanovi/${ja}`, { uloga: 'citanje' }))
        .statusCode,
    ).toBe(200);
  });

  it('opoziv: Ivan izlazi, Marko dobiva novi ključ, stari ključ ne otvara novu verziju', async () => {
    const { ana, marko, ivan, sefId, kljuc } = await pocetak();
    await dodaj(ana, marko, sefId, kljuc, 'pisanje');
    await dodaj(ana, ivan, sefId, kljuc, 'citanje');
    const novi = noviKljucSefa();
    const zahtjev = (kljucevi: Korisnik[], generacija = 2) => ({
      uklonjeni: [uBase64(ivan.userId)],
      generacija,
      verzija: 2,
      paket: uBase64(encryptVault(SADRZAJ, novi, { vaultId: sefId, verzija: 2 })),
      nazivSifrat: uBase64(zakljucajNaziv('Produkcija', novi, sefId)),
      kljucevi: kljucevi.map((k) => ({
        userId: uBase64(k.userId),
        zakljucaniKljuc: uBase64(zakljucajKljucSefa(novi, k.par.publicKey, ana.par.privateKey)),
      })),
    });

    // odbija: novi ključevi ne pokrivaju Marka, ili pokrivaju i uklonjenog Ivana, ili kriva generacija
    expect((await ana.zahtjev('POST', `/sefovi/${sefId}/opoziv`, zahtjev([ana]))).statusCode).toBe(
      400,
    );
    expect(
      (await ana.zahtjev('POST', `/sefovi/${sefId}/opoziv`, zahtjev([ana, marko, ivan])))
        .statusCode,
    ).toBe(400);
    expect(
      (await ana.zahtjev('POST', `/sefovi/${sefId}/opoziv`, zahtjev([ana, marko], 5))).statusCode,
    ).toBe(409);
    expect(
      (await marko.zahtjev('POST', `/sefovi/${sefId}/opoziv`, zahtjev([ana, marko]))).statusCode,
    ).toBe(403);
    expect(t.pohrana.objekti.size).toBe(1); // odbijeni opozivi ne ostavljaju smeće

    expect(
      (await ana.zahtjev('POST', `/sefovi/${sefId}/opoziv`, zahtjev([ana, marko]))).statusCode,
    ).toBe(200);
    expect(t.pohrana.objekti.size).toBe(1); // stari objekt obrisan
    expect((await ivan.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).statusCode).toBe(404);

    const clanovi = (await ana.zahtjev('GET', `/sefovi/${sefId}/clanovi`)).json();
    expect(clanovi.map((c: { email: string }) => c.email).sort()).toEqual([
      'ana@imora.hr',
      'marko@imora.hr',
    ]);
    expect(clanovi.every((c: { generacijaKljuca: number }) => c.generacijaKljuca === 2)).toBe(true);

    const { verzija, paket } = SadrzajOdgovor.parse(
      (await marko.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).json(),
    );
    expect(() => decryptVault(paket, kljuc, { vaultId: sefId, verzija })).toThrow(); // Ivanov stari ključ ne pomaže
    expect(decryptVault(paket, novi, { vaultId: sefId, verzija })).toEqual(SADRZAJ);
  });

  it('administrator ne može opozvati sam sebe', async () => {
    const { ana, sefId } = await pocetak();
    const novi = noviKljucSefa();
    const odg = await ana.zahtjev('POST', `/sefovi/${sefId}/opoziv`, {
      uklonjeni: [uBase64(ana.userId)],
      generacija: 2,
      verzija: 2,
      paket: uBase64(encryptVault(SADRZAJ, novi, { vaultId: sefId, verzija: 2 })),
      nazivSifrat: uBase64(zakljucajNaziv('Produkcija', novi, sefId)),
      kljucevi: [{ userId: uBase64(ana.userId), zakljucaniKljuc: uBase64(new Uint8Array(73)) }],
    });
    expect(odg.statusCode).toBe(400);
  });

  it('uklanjanje iz organizacije: Ivan odmah gubi pristup, a sef čeka opoziv', async () => {
    const { ana, ivan, org, projekt, sefId, kljuc } = await pocetak();
    await dodaj(ana, ivan, sefId, kljuc, 'citanje');
    expect((await ivan.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).statusCode).toBe(200);

    expect(
      (await ana.zahtjev('DELETE', `/organizacije/${org.id}/clanovi/${hex(ivan.userId)}`))
        .statusCode,
    ).toBe(200);
    expect((await ivan.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).statusCode).toBe(404);
    const [s] = (await ana.zahtjev('GET', `/projekti/${projekt.id}/sefovi`)).json();
    expect(s.cekaOpoziv).toBe(true);
    const ivanUSefu = (await ana.zahtjev('GET', `/sefovi/${sefId}/clanovi`))
      .json()
      .find((c: { email: string }) => c.email === 'ivan@imora.hr');
    expect(ivanUSefu.uOrganizaciji).toBe(false);

    // vlasnika nitko ne uklanja
    expect(
      (await ana.zahtjev('DELETE', `/organizacije/${org.id}/clanovi/${hex(ana.userId)}`))
        .statusCode,
    ).toBe(403);
  });
});
