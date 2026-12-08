// Ulazna točka: učita postavke, pokrene migracije i posluži API.
import { init } from '@imora/crypto';
import { postavkeIzOkruzja, S3Pohrana } from '@imora/storage';
import { napraviAplikaciju } from './aplikacija';
import { napraviBazu, pokreniMigracije } from './baza/veza';
import { ucitajOkruzje } from './okruzje';

const env = ucitajOkruzje();
await init();
const { db } = napraviBazu(env.DATABASE_URL);
await pokreniMigracije(db);

// ista izvedba za QStorage i lokalni RustFS; razlikuju se samo varijable okružja
const pohrana = new S3Pohrana(postavkeIzOkruzja());
if (process.env.STORAGE_PROVIDER === 'lokalno') await pohrana.pripremi(); // lokalno napravi bucket

const app = await napraviAplikaciju({
  db,
  pohrana,
  jwtTajna: env.JWT_TAJNA,
  tajnaSoli: Buffer.from(env.TAJNA_SOLI, 'hex'),
  prijavaMax: 10,
  logiranje: true,
  izaProxyja: env.IZA_PROXYJA,
});
await app.listen({ port: env.PORT, host: env.HOST });
