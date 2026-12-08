// Argon2id u pregledniku: paket crypto se spakira esbuildom i izvrši u instaliranom Chromeu (WebAssembly).
// Preglednik je sporiji od Nodea jer libsodium ondje radi kao WASM bez višenitnosti; to je donja granica
// koju korisnik osjeti pri prijavi u webu.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { sazmi } from './statistika';

export const mjeriKdfPreglednik = async (n = 10) => {
  const paket = await build({
    entryPoints: [join(dirname(fileURLToPath(import.meta.url)), 'preglednik-ulaz.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    logLevel: 'error',
  });
  const preglednik = await chromium.launch({ channel: 'chrome' });
  try {
    const stranica = await preglednik.newPage();
    await stranica.addScriptTag({ content: paket.outputFiles[0]?.text ?? '' });
    const vremena = await stranica.evaluate((k) => window.mjeriKdf(k), n);
    return { sazetak: sazmi(vremena), verzija: preglednik.version() };
  } finally {
    await preglednik.close();
  }
};
