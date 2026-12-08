// Dnevnik pristupa na poslužitelju (FZ09): što se bilježi, tko smije čitati i da u njemu nema sadržaja sefa.
import { encryptVault, noviKljucSefa, zakljucajKljucSefa, zakljucajNaziv } from '@imora/crypto';
import { DnevnikUpis, uBase64 } from '@imora/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bazaDostupna, noviKorisnik, pripremiAplikaciju } from './pomocnici';

const dostupna = await bazaDostupna();
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

describe.skipIf(!dostupna)('dnevnik pristupa', () => {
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

  const noviSef = async (ana: Korisnik, projektId: string, naziv: string) => {
    const sefId = crypto.randomUUID();
    const kljuc = noviKljucSefa();
    await ana.zahtjev('POST', `/projekti/${projektId}/sefovi`, {
      sefId,
      nazivSifrat: uBase64(zakljucajNaziv(naziv, kljuc, sefId)),
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, ana.par.publicKey, ana.par.privateKey)),
      paket: uBase64(
        encryptVault(
          {
            stavke: [{ naziv: 'DATABASE_URL', vrijednost: 'KANARINAC', izmijenjeno: '2026-12-05' }],
          },
          kljuc,
          { vaultId: sefId, verzija: 1 },
        ),
      ),
    });
    return { sefId, kljuc };
  };

  /**
   * Ana: organizacija, Marko i Ivan članovi, sef Produkcija; Marka doda u sef (čitanje), Marko čita,
   * Ana mu promijeni ulogu, preimenuje sef i ukloni Ivana iz organizacije. Sve to mora biti u dnevniku.
   */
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
    const { sefId, kljuc } = await noviSef(ana, projekt.id, 'Produkcija');
    await ana.zahtjev('POST', `/sefovi/${sefId}/clanovi`, {
      userId: uBase64(marko.userId),
      uloga: 'citanje',
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, marko.par.publicKey, ana.par.privateKey)),
    });
    await marko.zahtjev('GET', `/sefovi/${sefId}/sadrzaj`);
    await ana.zahtjev('PATCH', `/sefovi/${sefId}/clanovi/${hex(marko.userId)}`, {
      uloga: 'pisanje',
    });
    await ana.zahtjev('PUT', `/sefovi/${sefId}/naziv`, {
      nazivSifrat: uBase64(zakljucajNaziv('Produkcija EU', kljuc, sefId)),
    });
    await ana.zahtjev('DELETE', `/organizacije/${org.id}/clanovi/${hex(ivan.userId)}`);
    return { ana, marko, ivan, org, projekt, sefId };
  };

  it('vlasnik vidi sve radnje od najnovijeg, s osobom na koju se odnose; bez sadržaja i naziva sefa', async () => {
    const { ana, org, sefId } = await pocetak();
    const odg = await ana.zahtjev('GET', `/organizacije/${org.id}/dnevnik`);
    expect(odg.statusCode).toBe(200);
    const upisi = DnevnikUpis.array().parse(odg.json());
    expect(upisi.map((u) => [u.radnja, u.korisnik.email, u.cilj?.email ?? null])).toEqual([
      ['uklanjanje_iz_organizacije', 'ana@imora.hr', 'ivan@imora.hr'],
      ['preimenovanje_sefa', 'ana@imora.hr', null],
      ['promjena_uloge', 'ana@imora.hr', 'marko@imora.hr'],
      ['citanje_sefa', 'marko@imora.hr', null],
      ['dodavanje_clana', 'ana@imora.hr', 'marko@imora.hr'],
      ['izrada_sefa', 'ana@imora.hr', null],
      ['dodavanje_u_organizaciju', 'ana@imora.hr', 'ivan@imora.hr'],
      ['dodavanje_u_organizaciju', 'ana@imora.hr', 'marko@imora.hr'],
    ]);
    expect(upisi.find((u) => u.radnja === 'citanje_sefa')).toMatchObject({ sefId, verzija: 1 });
    // dnevnik zna DA je Marko čitao, ali ne ŠTO: ni tajne ni naziva sefa (šifriran je)
    expect(odg.body).not.toMatch(/KANARINAC|DATABASE_URL|Produkcija/);
  });

  it('tko smije čitati: vlasnik organizaciju, administrator svoj sef; ostali 403 ili 404', async () => {
    const { ana, marko, ivan, org, projekt, sefId } = await pocetak();
    expect((await marko.zahtjev('GET', `/organizacije/${org.id}/dnevnik`)).statusCode).toBe(403);
    expect((await marko.zahtjev('GET', `/sefovi/${sefId}/dnevnik`)).statusCode).toBe(403); // pisanje nije administrator
    expect((await ivan.zahtjev('GET', `/organizacije/${org.id}/dnevnik`)).statusCode).toBe(404); // više nije član
    expect((await ivan.zahtjev('GET', `/sefovi/${sefId}/dnevnik`)).statusCode).toBe(404);

    // administrator vidi samo svoj sef, ne i druge sefove organizacije
    const drugi = await noviSef(ana, projekt.id, 'Razvoj');
    const zaSef = DnevnikUpis.array().parse(
      (await ana.zahtjev('GET', `/sefovi/${sefId}/dnevnik`)).json(),
    );
    expect(zaSef.every((u) => u.sefId === sefId)).toBe(true);
    expect(zaSef.some((u) => u.sefId === drugi.sefId)).toBe(false);
    expect(zaSef.map((u) => u.radnja)).not.toContain('dodavanje_u_organizaciju');
  });

  it('filtri: koliko i prije (stranice), korisnik, datum; neispravan upit je 400', async () => {
    const { ana, marko, org } = await pocetak();
    const put = `/organizacije/${org.id}/dnevnik`;
    const prva = DnevnikUpis.array().parse((await ana.zahtjev('GET', `${put}?koliko=3`)).json());
    expect(prva).toHaveLength(3);
    const druga = DnevnikUpis.array().parse(
      (await ana.zahtjev('GET', `${put}?koliko=3&prije=${prva.at(-1)?.id}`)).json(),
    );
    expect(druga).toHaveLength(3);
    expect(Math.max(...druga.map((u) => u.id))).toBeLessThan(Math.min(...prva.map((u) => u.id)));

    const markovi = DnevnikUpis.array().parse(
      (await ana.zahtjev('GET', `${put}?korisnik=${hex(marko.userId)}`)).json(),
    );
    expect(markovi.map((u) => u.radnja)).toEqual(['citanje_sefa']);

    const danas = new Date().toISOString().slice(0, 10);
    expect((await ana.zahtjev('GET', `${put}?od=${danas}&do=${danas}`)).json()).toHaveLength(8);
    expect((await ana.zahtjev('GET', `${put}?od=2099-01-01`)).json()).toHaveLength(0);
    expect((await ana.zahtjev('GET', `${put}?do=2000-01-01`)).json()).toHaveLength(0);
    expect((await ana.zahtjev('GET', `${put}?od=jucer`)).statusCode).toBe(400);
    expect((await ana.zahtjev('GET', `${put}?koliko=10000`)).statusCode).toBe(400);
  });
});
