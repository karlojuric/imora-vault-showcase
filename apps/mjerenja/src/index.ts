// pnpm --filter @imora/mjerenja mjeri <kdf|velicina|pohrana> [--n 20] [--oznaka qstorage]
// Ispiše tablicu i spremi JSON u docs/evaluacija/rezultati/, s opisom računala (bez imena i ključeva).
import { mkdir, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { init } from '@imora/crypto';
import { mjeriKdfNode } from './kdf';
import { mjeriPohranu } from './pohrana';
import { mjeriKdfPreglednik } from './preglednik';
import { ms } from './statistika';
import { izmjeriVelicine } from './velicina';

const REZULTATI = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/evaluacija/rezultati',
);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { n: { type: 'string' }, oznaka: { type: 'string' } },
});
const vrsta = positionals[0];
await init();
const n = values.n ? Number(values.n) : undefined;

const racunalo = {
  procesor: cpus()[0]?.model.trim(),
  jezgri: cpus().length,
  memorijaGiB: Math.round(totalmem() / 2 ** 30),
  sustav: `${platform()} ${release()} ${arch()}`,
  node: process.version,
};

const spremi = async (podaci: object) => {
  const datum = new Date().toISOString().slice(0, 10);
  const ime = [datum, vrsta, values.oznaka].filter(Boolean).join('-');
  await mkdir(REZULTATI, { recursive: true });
  const put = join(REZULTATI, `${ime}.json`);
  await writeFile(
    put,
    `${JSON.stringify({ vrsta, vrijeme: new Date().toISOString(), racunalo, ...podaci }, null, 2)}\n`,
  );
  console.log(`\nSpremljeno: docs/evaluacija/rezultati/${ime}.json`);
};

const kb = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KiB`);

if (vrsta === 'kdf') {
  const node = await mjeriKdfNode(n);
  const chrome = await mjeriKdfPreglednik(n);
  console.log(`Argon2id (INTERACTIVE: 2 prolaza, 64 MiB), ${racunalo.procesor}\n`);
  console.log('| okružje | n | min | medijan | p95 | max |\n|---|---|---|---|---|---|');
  for (const [ime, s] of [
    [`Node ${process.version} (CLI)`, node],
    [`Chrome ${chrome.verzija} (web)`, chrome.sazetak],
  ] as const)
    console.log(
      `| ${ime} | ${s.n} | ${ms(s.min)} | ${ms(s.medijan)} | ${ms(s.p95)} | ${ms(s.max)} |`,
    );
  await spremi({ node, chrome: { verzija: chrome.verzija, ...chrome.sazetak } });
} else if (vrsta === 'velicina') {
  const redovi = izmjeriVelicine();
  console.log('| tajni | JSON | paket | omjer |\n|---|---|---|---|');
  for (const r of redovi) {
    if (r.paket !== r.ocekivano) throw new Error(`Paket ${r.paket} B, očekivano ${r.ocekivano} B`);
    console.log(
      `| ${r.tajni} | ${kb(r.json)} | ${kb(r.paket)} | ${(r.paket / r.json).toFixed(2)} |`,
    );
  }
  await spremi({ redovi });
} else if (vrsta === 'pohrana') {
  const r = await mjeriPohranu(n);
  console.log(`Pohrana ${r.posluzitelj}, ${r.n} ponavljanja po veličini (medijan / p95)\n`);
  console.log('| veličina | spremi | dohvati | obriši |\n|---|---|---|---|');
  for (const x of r.rezultati)
    console.log(
      `| ${kb(x.velicina)} | ${ms(x.spremi.medijan)} / ${ms(x.spremi.p95)} | ${ms(x.dohvati.medijan)} / ${ms(x.dohvati.p95)} | ${ms(x.obrisi.medijan)} / ${ms(x.obrisi.p95)} |`,
    );
  await spremi(r);
} else {
  console.error('Upotreba: mjeri <kdf|velicina|pohrana> [--n 20] [--oznaka qstorage]');
  process.exit(2);
}
