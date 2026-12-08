// Postavke za drizzle-kit: iz sheme generira SQL migracije u mapu drizzle/.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/baza/shema.ts',
  out: './drizzle',
});
