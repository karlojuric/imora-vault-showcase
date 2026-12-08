// Postavke poslužitelja iz varijabli okružja; pogrešna ili nedostajuća vrijednost zaustavlja pokretanje.
import { z } from 'zod';

const Okruzje = z.object({
  DATABASE_URL: z.string().startsWith('postgres'),
  JWT_TAJNA: z.string().min(32, 'JWT_TAJNA mora imati barem 32 znaka'),
  TAJNA_SOLI: z.string().regex(/^[0-9a-f]{64}$/, 'TAJNA_SOLI: 32 B kao 64 heksadecimalna znaka'),
  PORT: z.coerce.number().int().default(3000),
  // u Dockeru 0.0.0.0 (dostupno samo unutar mreže kontejnera); lokalno ostaje 127.0.0.1
  HOST: z.string().default('127.0.0.1'),
  // iza Caddyja: adresa klijenta dolazi u X-Forwarded-For (ograničenje prijava po adresi, D3)
  IZA_PROXYJA: z.stringbool().default(false),
});

export const ucitajOkruzje = (env: NodeJS.ProcessEnv = process.env) => {
  const r = Okruzje.safeParse(env);
  if (!r.success) {
    // ispisuje samo nazive varijabli i razlog, nikad vrijednosti
    const greske = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Neispravne postavke poslužitelja:\n${greske}`);
  }
  return r.data;
};
