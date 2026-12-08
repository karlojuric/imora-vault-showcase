// Naredbe za backup izvan stroja:
//   kljuc               novi par ključeva (javni ide na poslužitelj, privatni u Vault i na papir)
//   posalji             (na poslužitelju) stdin → zapečati javnim ključem → QStorage backup/…
//   otvori <izvor> <odredište>  (kod vlasnika) datoteka ili backup/dan-N.bin → otpečati → datoteka (.sql.gz)
// Rezultat ide u datoteku, ne na stdout: pnpm i drugi omotači na stdout dopisuju svoje redove i kvare backup.
// Ključevi i pristup pohrani dolaze iz okružja (na poslužitelju imora.env; kod vlasnika imora-vault run).
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { postavkeIzOkruzja, S3Pohrana } from '@imora/storage';
import sodium from 'libsodium-wrappers-sumo';
import { imenaBackupa, noviParBackupa, otpecati, zapecati } from './backup';

await sodium.ready;
const [naredba, izvor, odrediste] = process.argv.slice(2);
const obavezno = (ime: string) => {
  const v = process.env[ime];
  if (!v) throw new Error(`Nedostaje ${ime}`);
  return sodium.from_base64(v);
};

if (naredba === 'kljuc') {
  const { javni, privatni } = noviParBackupa();
  console.error('Javni ključ (ide na poslužitelj, nije tajna):');
  console.log(`BACKUP_JAVNI_KLJUC=${javni}`);
  console.error(
    '\nPrivatni ključ (u Vault, sef za oporavak, I NA PAPIR; bez njega se backup ne otvara):',
  );
  console.log(`BACKUP_PRIVATNI_KLJUC=${privatni}`);
} else if (naredba === 'posalji') {
  const podaci = new Uint8Array(await buffer(process.stdin));
  if (podaci.length < 100) throw new Error('Backup je prazan ili prekratak; ništa nije poslano');
  const paket = zapecati(podaci, obavezno('BACKUP_JAVNI_KLJUC'));
  const pohrana = new S3Pohrana(postavkeIzOkruzja());
  for (const ime of imenaBackupa(new Date())) await pohrana.spremi(ime, paket);
  console.log(`poslano ${imenaBackupa(new Date()).join(', ')} (${paket.length} B)`);
} else if (naredba === 'otvori' && izvor && odrediste) {
  // pnpm --filter pokreće naredbu iz apps/api; putanje vrijede od mape u kojoj ju je korisnik upisao
  const mapa = process.env.INIT_CWD ?? process.cwd();
  const paket = izvor.startsWith('backup/')
    ? await new S3Pohrana(postavkeIzOkruzja()).dohvati(izvor)
    : new Uint8Array(await readFile(resolve(mapa, izvor)));
  const dump = otpecati(paket, obavezno('BACKUP_PRIVATNI_KLJUC'));
  await writeFile(resolve(mapa, odrediste), dump, { mode: 0o600 }); // otvoreni backup sadrži e-mailove: samo vlasnik čita
  console.error(`otvoreno u ${odrediste} (${dump.length} B); vraćanje: psql < datoteka`);
} else {
  console.error(
    'Upotreba: backup-cli <kljuc | posalji | otvori <datoteka ili backup/dan-N.bin> <odredište.sql.gz>>',
  );
  process.exit(2);
}
