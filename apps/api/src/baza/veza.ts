// Veza na PostgreSQL i pokretanje migracija.
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as shema from './shema';

export const napraviBazu = (url: string) => {
  const sql = postgres(url, { max: 10, onnotice: () => {} });
  const db = drizzle(sql, { schema: shema });
  return { db, zatvori: () => sql.end() };
};

export type Baza = ReturnType<typeof napraviBazu>['db'];

const MIGRACIJE = fileURLToPath(new URL('../../drizzle', import.meta.url));

export const pokreniMigracije = (db: Baza) => migrate(db, { migrationsFolder: MIGRACIJE });
