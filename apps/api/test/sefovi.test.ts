// Organizacije, projekti i sefovi od kraja do kraja: klijent šifrira pravim kodom, poslužitelj sprema samo šifrate.
import {
  decryptVault,
  encryptVault,
  noviKljucSefa,
  otkljucajKljucSefa,
  otkljucajNaziv,
  type SadrzajSefa,
  zakljucajKljucSefa,
  zakljucajNaziv,
} from '@imora/crypto';
import { SadrzajOdgovor, SefUPopisu, uBase64 } from '@imora/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clanstvoSefa } from '../src/baza/shema';
import { bazaDostupna, noviKorisnik, pripremiAplikaciju } from './pomocnici';

const dostupna = await bazaDostupna();
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

const SADRZAJ: SadrzajSefa = {
  stavke: [
    {
      naziv: 'DATABASE_URL',
      vrijednost: 'postgres://gym:KANARINAC-7f3a@db/gym',
      izmijenjeno: '2026-12-05',
    },
  ],
};

describe.skipIf(!dostupna)('organizacije, projekti i sefovi', () => {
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

  /** Ana napravi organizaciju Imora i projekt GymApp; Marko je član organizacije. */
  const pocetak = async () => {
    const ana = await noviKorisnik(t.app, 'ana@imora.hr');
    const marko = await noviKorisnik(t.app, 'marko@imora.hr');
    const org = (await ana.zahtjev('POST', '/organizacije', { naziv: 'Imora d.o.o.' })).json();
    await ana.zahtjev('POST', `/organizacije/${org.id}/clanovi`, { email: 'marko@imora.hr' });
    const projekt = (
      await ana.zahtjev('POST', `/organizacije/${org.id}/projekti`, { naziv: 'GymApp' })
    ).json();
    return { ana, marko, org, projekt };
  };

  /** Ana na svom laptopu napravi sef Produkcija: ključ sefa, šifrirani naziv i prvi paket. */
  const napraviSef = async (ana: Awaited<ReturnType<typeof noviKorisnik>>, projektId: string) => {
    const sefId = crypto.randomUUID();
    const kljuc = noviKljucSefa();
    const odg = await ana.zahtjev('POST', `/projekti/${projektId}/sefovi`, {
      sefId,
      nazivSifrat: uBase64(zakljucajNaziv('Produkcija', kljuc, sefId)),
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, ana.par.publicKey, ana.par.privateKey)),
      paket: uBase64(encryptVault(SADRZAJ, kljuc, { vaultId: sefId, verzija: 1 })),
    });
    return { odg, sefId, kljuc };
  };

  it('bez tokena ili s lažnim tokenom → 401', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/organizacije' })).statusCode).toBe(401);
    const lazni = await t.app.inject({
      method: 'GET',
      url: '/organizacije',
      headers: { authorization: 'Bearer abc.def.ghi' },
    });
    expect(lazni.statusCode).toBe(401);
  });

  it('organizacija: autor je vlasnik, član vidi projekte, ali ih ne smije praviti', async () => {
    const { ana, marko, org } = await pocetak();
    expect((await ana.zahtjev('GET', '/organizacije')).json()).toEqual([
      { id: org.id, naziv: 'Imora d.o.o.', uloga: 'vlasnik' },
    ]);
    expect((await marko.zahtjev('GET', '/organizacije')).json()[0].uloga).toBe('clan');
    expect((await marko.zahtjev('GET', `/organizacije/${org.id}/projekti`)).json()).toHaveLength(1);
    expect(
      (await marko.zahtjev('POST', `/organizacije/${org.id}/projekti`, { naziv: 'Tajno' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await ana.zahtjev('POST', `/organizacije/${org.id}/clanovi`, { email: 'marko@imora.hr' }))
        .statusCode,
    ).toBe(409);
    // poruka kaže što napraviti, a ne samo "Ne postoji"
    const nema = await ana.zahtjev('POST', `/organizacije/${org.id}/clanovi`, {
      email: 'nema.racuna@imora.hr',
    });
    expect(nema.statusCode).toBe(404);
    expect(nema.json().greska).toMatch(/prvo mora registrirati/);
  });

  it('netko izvan organizacije ne saznaje ni da postoji (404)', async () => {
    const { org, projekt } = await pocetak();
    const ivan = await noviKorisnik(t.app, 'ivan@drugafirma.hr');
    expect((await ivan.zahtjev('GET', `/organizacije/${org.id}/projekti`)).statusCode).toBe(404);
    expect((await ivan.zahtjev('GET', `/projekti/${projekt.id}/sefovi`)).statusCode).toBe(404);
  });

  it('sef: Ana ga napravi, otključa ključ iz popisa i pročita sadržaj; u pohrani je samo šifrat', async () => {
    const { ana, projekt } = await pocetak();
    const { odg, sefId } = await napraviSef(ana, projekt.id);
    expect(odg.statusCode).toBe(201);

    // kao CLI: popis → moj zaključani ključ → ključ sefa → naziv i sadržaj
    const [s] = SefUPopisu.array().parse(
      (await ana.zahtjev('GET', `/projekti/${projekt.id}/sefovi`)).json(),
    );
    expect(s?.uloga).toBe('administrator');
    const kljuc = otkljucajKljucSefa(
      s?.zakljucaniKljuc ?? new Uint8Array(),
      ana.par.publicKey,
      ana.par.privateKey,
    );
    expect(otkljucajNaziv(s?.nazivSifrat ?? new Uint8Array(), kljuc, sefId)).toBe('Produkcija');
    const { verzija, paket } = SadrzajOdgovor.parse(
      (await ana.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).json(),
    );
    expect(decryptVault(paket, kljuc, { vaultId: sefId, verzija })).toEqual(SADRZAJ);

    // kanarinac: u pohrani je točno jedan objekt i nema ničeg čitljivog
    expect(t.pohrana.objekti.size).toBe(1);
    for (const [ime, b] of t.pohrana.objekti) {
      expect(ime).toMatch(/^v\/[0-9a-f]{32}\.bin$/);
      expect(Buffer.from(b).includes('KANARINAC')).toBe(false);
    }
  });

  it('vlasnik organizacije nije automatski u sefu: Marko ga ne vidi ni ne čita (404)', async () => {
    const { ana, marko, projekt } = await pocetak();
    const { sefId } = await napraviSef(ana, projekt.id);
    expect((await marko.zahtjev('GET', `/projekti/${projekt.id}/sefovi`)).json()).toEqual([]);
    expect((await marko.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).statusCode).toBe(404);
    expect(
      (
        await marko.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, {
          verzija: 2,
          paket: uBase64(new Uint8Array(64)),
        })
      ).statusCode,
    ).toBe(404);
  });

  it('nova verzija: samo n+1, a stari objekt se briše; zastarjela verzija → 409', async () => {
    const { ana, projekt } = await pocetak();
    const { sefId, kljuc } = await napraviSef(ana, projekt.id);
    const v2 = {
      stavke: [
        ...SADRZAJ.stavke,
        { naziv: 'STRIPE_KEY', vrijednost: 'sk_test_x', izmijenjeno: '2026-12-05' },
      ],
    };
    const paket2 = uBase64(encryptVault(v2, kljuc, { vaultId: sefId, verzija: 2 }));

    expect(
      (await ana.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket: paket2 }))
        .statusCode,
    ).toBe(200);
    expect(t.pohrana.objekti.size).toBe(1); // stari objekt obrisan
    expect(
      (await ana.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket: paket2 }))
        .statusCode,
    ).toBe(409);
    expect(
      (await ana.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 5, paket: paket2 }))
        .statusCode,
    ).toBe(409);
    expect(t.pohrana.objekti.size).toBe(1); // odbijeni pokušaji ne ostavljaju smeće

    const { verzija, paket } = SadrzajOdgovor.parse(
      (await ana.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).json(),
    );
    expect(decryptVault(paket, kljuc, { vaultId: sefId, verzija })).toEqual(v2);
  });

  it('uloga čitanje ne smije spremati, preimenovati ni brisati (403)', async () => {
    const { ana, marko, projekt } = await pocetak();
    const { sefId, kljuc } = await napraviSef(ana, projekt.id);
    // dodavanje člana u sef dolazi u tjednu 6; ovdje ga upisujemo izravno u bazu
    await t.db.insert(clanstvoSefa).values({
      sefId,
      korisnikId: marko.userId,
      uloga: 'citanje',
      zakljucaniKljuc: zakljucajKljucSefa(kljuc, marko.par.publicKey, ana.par.privateKey),
      generacijaKljuca: 1,
      dodao: ana.userId,
    });
    expect((await marko.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).statusCode).toBe(200);
    const paket = uBase64(encryptVault(SADRZAJ, kljuc, { vaultId: sefId, verzija: 2 }));
    expect(
      (await marko.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket })).statusCode,
    ).toBe(403);
    const naziv = uBase64(zakljucajNaziv('Hakirano', kljuc, sefId));
    expect(
      (await marko.zahtjev('PUT', `/sefovi/${sefId}/naziv`, { nazivSifrat: naziv })).statusCode,
    ).toBe(403);
    expect((await marko.zahtjev('DELETE', `/sefovi/${sefId}`)).statusCode).toBe(403);
    await t.db
      .update(clanstvoSefa)
      .set({ uloga: 'pisanje' })
      .where(eq(clanstvoSefa.korisnikId, marko.userId));
    expect(
      (await marko.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket })).statusCode,
    ).toBe(200);
  });

  it('administrator preimenuje i obriše sef; objekt nestaje iz pohrane', async () => {
    const { ana, projekt } = await pocetak();
    const { sefId, kljuc } = await napraviSef(ana, projekt.id);
    const naziv = uBase64(zakljucajNaziv('Produkcija EU', kljuc, sefId));
    expect(
      (await ana.zahtjev('PUT', `/sefovi/${sefId}/naziv`, { nazivSifrat: naziv })).statusCode,
    ).toBe(200);
    expect((await ana.zahtjev('DELETE', `/sefovi/${sefId}`)).statusCode).toBe(200);
    expect(t.pohrana.objekti.size).toBe(0);
    expect((await ana.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`)).statusCode).toBe(404);
  });

  it('isti sefId drugi put → 409 i bez zaostalog objekta', async () => {
    const { ana, projekt } = await pocetak();
    const { sefId, kljuc } = await napraviSef(ana, projekt.id);
    const ponovno = await ana.zahtjev('POST', `/projekti/${projekt.id}/sefovi`, {
      sefId,
      nazivSifrat: uBase64(zakljucajNaziv('Kopija', kljuc, sefId)),
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, ana.par.publicKey, ana.par.privateKey)),
      paket: uBase64(encryptVault(SADRZAJ, kljuc, { vaultId: sefId, verzija: 1 })),
    });
    expect(ponovno.statusCode).toBe(409);
    expect(t.pohrana.objekti.size).toBe(1);
  });

  it('dnevnik bilježi izradu, čitanje i izmjenu, s verzijom, ali ne i sadržaj', async () => {
    const { ana, projekt, org } = await pocetak();
    const { sefId, kljuc } = await napraviSef(ana, projekt.id);
    await ana.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`);
    const paket = uBase64(encryptVault(SADRZAJ, kljuc, { vaultId: sefId, verzija: 2 }));
    await ana.zahtjev('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija: 2, paket });
    const upisi = (await t.db.query.dnevnikPristupa.findMany()).filter((u) => u.sefId === sefId);
    expect(upisi.map((u) => [u.radnja, u.verzija])).toEqual([
      ['izrada_sefa', 1],
      ['citanje_sefa', 1],
      ['izmjena_sefa', 2],
    ]);
    expect(upisi.every((u) => u.organizacijaId === org.id)).toBe(true);
  });
});
