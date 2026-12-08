// Testna baza (imora_test) i aplikacija za testove; baza se prazni prije svakog testa.
import {
  deriveKeys,
  generateSecretKey,
  generirajParKljuceva,
  generirajSol,
  init,
  zakljucajPrivatni,
} from '@imora/crypto';
import { uBase64 } from '@imora/shared';
import { MemorijskaPohrana } from '@imora/storage';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { napraviAplikaciju } from '../src/aplikacija';
import { napraviBazu, pokreniMigracije } from '../src/baza/veza';

// lokalne razvojne vrijednosti iz .env.example, nikad pravi podaci
const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://imora:imora-lokalno@localhost:5433/imora';
/** Svaki paket koji testira protiv poslužitelja ima svoju bazu, da se testovi ne ometaju. */
const urlBaze = (ime: string) => ADMIN_URL.replace(/\/[^/]+$/, `/${ime}`);

export const bazaDostupna = async (ime = 'imora_test') => {
  const s = postgres(ADMIN_URL, { max: 1, connect_timeout: 2, onnotice: () => {} });
  try {
    const postoji = await s`select 1 from pg_database where datname = ${ime}`;
    if (postoji.length === 0) await s.unsafe(`create database "${ime}"`);
    return true;
  } catch {
    return false;
  } finally {
    await s.end();
  }
};

export const pripremiAplikaciju = async (
  prijavaMax = 1000,
  ime = 'imora_test',
  izaProxyja = false,
) => {
  await init();
  const { db, zatvori } = napraviBazu(urlBaze(ime));
  await pokreniMigracije(db);
  const pohrana = new MemorijskaPohrana();
  const app = await napraviAplikaciju({
    db,
    pohrana,
    jwtTajna: 'testna-tajna-koja-ima-barem-32-znaka!!',
    tajnaSoli: new Uint8Array(32).fill(5),
    prijavaMax,
    izaProxyja,
  });
  const isprazni = () =>
    db.execute(
      sql`truncate dnevnik_pristupa, clanstvo_sefa, sef, projekt, clan_organizacije, organizacija, korisnik restart identity cascade`,
    );
  return {
    app,
    db,
    pohrana,
    isprazni: async () => {
      await isprazni();
      pohrana.objekti.clear();
    },
    zatvori: async () => {
      await app.close();
      await zatvori();
    },
  };
};

type Aplikacija = Awaited<ReturnType<typeof napraviAplikaciju>>;

/**
 * Registrira i prijavi korisnika kao što će to raditi CLI, pa vrati token i ključeve.
 * Ključevi ostaju u testu (na "klijentu"); poslužitelj dobije samo authKey i javni ključ.
 */
export const noviKorisnik = async (app: Aplikacija, email: string) => {
  const sol = generirajSol();
  const { authKey, masterKey } = deriveKeys('lozinka-za-test', sol, generateSecretKey());
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const par = generirajParKljuceva();
  await app.inject({
    method: 'POST',
    url: '/auth/registracija',
    payload: {
      email,
      userId: uBase64(userId),
      sol: uBase64(sol),
      authKey: uBase64(authKey),
      javniKljuc: uBase64(par.publicKey),
      zakljucaniPrivatni: uBase64(zakljucajPrivatni(par.privateKey, masterKey, userId)),
    },
  });
  const prijava = await app.inject({
    method: 'POST',
    url: '/auth/prijava',
    payload: { email, authKey: uBase64(authKey) },
  });
  const token: string = prijava.json().token;

  /** Zahtjev s tokenom ovog korisnika. */
  const zahtjev = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
  ) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });

  return { email, userId, par, zahtjev };
};
