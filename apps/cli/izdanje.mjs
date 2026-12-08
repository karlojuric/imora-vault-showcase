// Izdanje CLI-ja za instalaciju bez repoa: izdanje/imora-vault-<verzija>.tgz (npm i -g ./datoteka.tgz).
// Paket ima jednu datoteku (dist/imora-vault.js, svi paketi Vaulta unutra) i jednu ovisnost s npm-a,
// @napi-rs/keyring, jer je izvorni modul za OS keychain i ima zasebnu izvedbu za svaki sustav.
//
// Isti kod daje isti paket (esbuild je deterministički, npm pack postavlja fiksna vremena), pa svatko
// može izgraditi paket iz repoa i usporediti SHA-256 s onim koji poslužuje vault.example.com (ADR-0008, I4).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const cli = JSON.parse(readFileSync('package.json', 'utf8'));
const verzija = cli.version;
await import('./build.mjs'); // dist/imora-vault.js

const radna = join('izdanje', 'paket');
rmSync('izdanje', { recursive: true, force: true });
mkdirSync(join(radna, 'dist'), { recursive: true });
copyFileSync('dist/imora-vault.js', join(radna, 'dist', 'imora-vault.js'));
writeFileSync(
  join(radna, 'package.json'),
  `${JSON.stringify(
    {
      name: 'imora-vault',
      version: verzija,
      description:
        'Vault: tajne tima šifrirane na uređaju; pokretanje aplikacija bez .env datoteke.',
      type: 'module',
      bin: { 'imora-vault': 'dist/imora-vault.js' },
      engines: { node: '>=22' },
      dependencies: { '@napi-rs/keyring': cli.dependencies['@napi-rs/keyring'] },
    },
    null,
    2,
  )}\n`,
);
execFileSync('npm', ['pack', '--silent', '--pack-destination', '..'], {
  cwd: radna,
  stdio: ['ignore', 'ignore', 'inherit'],
  shell: process.platform === 'win32', // npm je na Windowsima .cmd
});
rmSync(radna, { recursive: true });

const ime = `imora-vault-${verzija}.tgz`;
const zbroj = createHash('sha256')
  .update(readFileSync(join('izdanje', ime)))
  .digest('hex');
// isti oblik kao sha256sum, pa radi `sha256sum -c SHA256SUMS`
writeFileSync(join('izdanje', 'SHA256SUMS'), `${zbroj}  ${ime}\n`);
writeFileSync(join('izdanje', 'najnovije.txt'), `${verzija}\n`);
console.log(`${ime}\n${zbroj}`);
