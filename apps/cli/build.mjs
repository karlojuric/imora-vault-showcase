// Jedna datoteka dist/imora-vault.js sa svim paketima Imore; keyring ostaje vanjski jer je izvorni (native) modul.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/imora-vault.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@napi-rs/keyring'],
  banner: {
    // dio ovisnosti su CommonJS i traže require; u ESM paketu ga treba napraviti
    js: "#!/usr/bin/env node\nimport { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);",
  },
  logLevel: 'info',
});
