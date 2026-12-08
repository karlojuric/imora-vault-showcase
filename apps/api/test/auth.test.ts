// Registracija i prijava od kraja do kraja: pravi klijentski kod iz @imora/crypto protiv pravog poslužitelja i baze.
import {
  deriveKeys,
  generateSecretKey,
  generirajParKljuceva,
  generirajSol,
  otkljucajPrivatni,
  provjeriPar,
  zakljucajPrivatni,
} from '@imora/crypto';
import { izBase64, PrijavaOdgovor, SolOdgovor, uBase64 } from '@imora/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { korisnik } from '../src/baza/shema';
import { bazaDostupna, pripremiAplikaciju } from './pomocnici';

const dostupna = await bazaDostupna();
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

describe.skipIf(!dostupna)('prijava preko authKeya', () => {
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

  const post = (url: string, body: unknown) =>
    t.app.inject({ method: 'POST', url, payload: body as object });

  /** Ono što će raditi CLI pri registraciji (Teorija pogl. 16, vodič: tok Registracija). */
  const registriraj = async (email: string, lozinka: string) => {
    const sol = generirajSol();
    const secretKey = generateSecretKey();
    const userId = crypto.getRandomValues(new Uint8Array(16));
    const { authKey, masterKey } = deriveKeys(lozinka, sol, secretKey);
    const par = generirajParKljuceva();
    const odg = await post('/auth/registracija', {
      email,
      userId: uBase64(userId),
      sol: uBase64(sol),
      authKey: uBase64(authKey),
      javniKljuc: uBase64(par.publicKey),
      zakljucaniPrivatni: uBase64(zakljucajPrivatni(par.privateKey, masterKey, userId)),
    });
    return { odg, secretKey, userId, par, authKey };
  };

  it('registracija i prijava: klijent dobije svoj privatni ključ i provjeri par', async () => {
    const r = await registriraj('ana@imora.hr', 'Ana-lozinka-1');
    expect(r.odg.statusCode).toBe(201);

    // prijava, točno kao CLI: sol → deriveKeys → authKey
    const { sol } = SolOdgovor.parse((await post('/auth/sol', { email: 'ana@imora.hr' })).json());
    const { authKey, masterKey } = deriveKeys('Ana-lozinka-1', sol, r.secretKey);
    const odg = await post('/auth/prijava', { email: 'ana@imora.hr', authKey: uBase64(authKey) });
    expect(odg.statusCode).toBe(200);

    const p = PrijavaOdgovor.parse(odg.json());
    const privatni = otkljucajPrivatni(p.zakljucaniPrivatni, masterKey, p.userId);
    expect(provjeriPar(privatni, p.javniKljuc)).toBe(true);
    expect(t.app.jwt.verify<{ sub: string }>(p.token).sub).toBe(
      Buffer.from(r.userId).toString('hex'),
    );
  });

  it('trajanje sesije: zadano 1 h (web), CLI smije do 12 h, više je 400', async () => {
    const r = await registriraj('ana@imora.hr', 'Ana-lozinka-1');
    const { sol } = SolOdgovor.parse((await post('/auth/sol', { email: 'ana@imora.hr' })).json());
    const authKey = uBase64(deriveKeys('Ana-lozinka-1', sol, r.secretKey).authKey);
    const trajanje = async (tijelo: object) => {
      const odg = await post('/auth/prijava', { email: 'ana@imora.hr', authKey, ...tijelo });
      if (odg.statusCode !== 200) return odg.statusCode;
      const { iat, exp } = t.app.jwt.decode<{ iat: number; exp: number }>(odg.json().token) ?? {};
      return ((exp ?? 0) - (iat ?? 0)) / 3600;
    };
    expect(await trajanje({})).toBe(1);
    expect(await trajanje({ trajanjeSati: 10 })).toBe(10);
    expect(await trajanje({ trajanjeSati: 12 })).toBe(12);
    expect(await trajanje({ trajanjeSati: 13 })).toBe(400); // granica je na poslužitelju
    expect(await trajanje({ trajanjeSati: 0 })).toBe(400);
    expect(await trajanje({ trajanjeSati: 1.5 })).toBe(400);
  });

  it('baza sadrži hash authKeya, a ne authKey (I2)', async () => {
    const r = await registriraj('ana@imora.hr', 'Ana-lozinka-1');
    const [red] = await t.db.select().from(korisnik);
    expect(red?.authHash).not.toEqual(r.authKey);
    expect(red?.authHash).toHaveLength(32);
  });

  it('kriva lozinka ili tuđi Secret Key → 401 (S1)', async () => {
    const r = await registriraj('ana@imora.hr', 'Ana-lozinka-1');
    const { sol } = SolOdgovor.parse((await post('/auth/sol', { email: 'ana@imora.hr' })).json());
    const kriva = deriveKeys('kriva-lozinka', sol, r.secretKey).authKey;
    const bezSecretKeya = deriveKeys('Ana-lozinka-1', sol, generateSecretKey()).authKey;
    expect(
      (await post('/auth/prijava', { email: 'ana@imora.hr', authKey: uBase64(kriva) })).statusCode,
    ).toBe(401);
    expect(
      (await post('/auth/prijava', { email: 'ana@imora.hr', authKey: uBase64(bezSecretKeya) }))
        .statusCode,
    ).toBe(401);
  });

  it('nepostojeći e-mail: stalna sol iste duljine i 401 (I7)', async () => {
    const a = izBase64((await post('/auth/sol', { email: 'direktor@imora.hr' })).json().sol);
    const b = izBase64((await post('/auth/sol', { email: 'direktor@imora.hr' })).json().sol);
    expect(a).toEqual(b);
    expect(a).toHaveLength(16);
    const odg = await post('/auth/prijava', {
      email: 'direktor@imora.hr',
      authKey: uBase64(new Uint8Array(32)),
    });
    expect(odg.statusCode).toBe(401);
  });

  it('isti e-mail drugi put → 409; neispravan zahtjev → 400', async () => {
    await registriraj('ana@imora.hr', 'Ana-lozinka-1');
    expect((await registriraj('ANA@imora.hr', 'nesto-drugo')).odg.statusCode).toBe(409);
    expect(
      (await post('/auth/prijava', { email: 'ana@imora.hr', authKey: 'kratko' })).statusCode,
    ).toBe(400);
  });

  it('prijava se zapisuje u dnevnik, bez IP adrese', async () => {
    const r = await registriraj('ana@imora.hr', 'Ana-lozinka-1');
    const { sol } = SolOdgovor.parse((await post('/auth/sol', { email: 'ana@imora.hr' })).json());
    await post('/auth/prijava', {
      email: 'ana@imora.hr',
      authKey: uBase64(deriveKeys('Ana-lozinka-1', sol, r.secretKey).authKey),
    });
    const upisi = await t.db.query.dnevnikPristupa.findMany();
    expect(upisi).toHaveLength(1);
    expect(upisi[0]?.radnja).toBe('prijava');
    expect(Object.keys(upisi[0] ?? {})).not.toContain('ip');
  });
});

describe.skipIf(!dostupna)('ograničenje pokušaja prijave (D3)', () => {
  it('nakon 3 pokušaja u minuti slijedi 429', async () => {
    const t = await pripremiAplikaciju(3);
    const pokusaj = () =>
      t.app.inject({
        method: 'POST',
        url: '/auth/prijava',
        payload: { email: 'ana@imora.hr', authKey: uBase64(new Uint8Array(32)) },
      });
    for (let i = 0; i < 3; i++) expect((await pokusaj()).statusCode).toBe(401);
    expect((await pokusaj()).statusCode).toBe(429);
    await t.zatvori();
  });

  it('iza Caddyja: ograničenje je po adresi klijenta iz X-Forwarded-For, a lažna adresa ispred se ne priznaje', async () => {
    const t = await pripremiAplikaciju(2, 'imora_test', true);
    // Caddy na kraj X-Forwarded-For dopiše stvarnu adresu; sve lijevo od nje upisao je klijent
    const pokusaj = (xff: string) =>
      t.app.inject({
        method: 'POST',
        url: '/auth/prijava',
        headers: { 'x-forwarded-for': xff },
        payload: { email: 'ana@imora.hr', authKey: uBase64(new Uint8Array(32)) },
      });
    expect((await pokusaj('203.0.113.1')).statusCode).toBe(401);
    expect((await pokusaj('203.0.113.1')).statusCode).toBe(401);
    expect((await pokusaj('203.0.113.1')).statusCode).toBe(429);
    // napadač mijenja "svoju" adresu ispred stvarne: i dalje je ista stvarna adresa
    expect((await pokusaj('198.51.100.7, 203.0.113.1')).statusCode).toBe(429);
    // druga stvarna adresa ima svoje ograničenje (svi korisnici ne dijele jedno)
    expect((await pokusaj('203.0.113.2')).statusCode).toBe(401);
    await t.zatvori();
  });
});
