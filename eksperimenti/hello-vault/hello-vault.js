// Eksperiment: lozinka -> ključ -> šifrirana tajna na QStorageu -> natrag, i dokaz da QStorage vidi samo nečitljive bajtove.
import sodium from 'libsodium-wrappers-sumo';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

await sodium.ready; // libsodium je WebAssembly: čekamo da se učita
const env = process.env;
const NONCE_BAJTOVA = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES; // 24

// 1. Lozinka + sol -> Argon2id -> ključ od 32 bajta (Teorija, pogl. 6)
function izvediKljuc(lozinka, sol) {
  return sodium.crypto_pwhash(
    sodium.crypto_aead_xchacha20poly1305_ietf_KEYBYTES, // 32 bajta, koliko treba XChaCha20
    lozinka,
    sol,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE, // broj prolaza (sporost)
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE, // 64 MiB memorije
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
}
const sol = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES); // 16 nasumičnih bajtova, nije tajna
const kljuc = izvediKljuc('Ana-voli-planine-1987', sol);

// 2. Tajna -> XChaCha20-Poly1305 -> nonce + šifrat (Teorija, pogl. 7)
const tajna = 'DATABASE_URL=postgres://gym:KANARINAC-7f3a@db.imora.local:5432/gym';
const nonce = sodium.randombytes_buf(NONCE_BAJTOVA); // nov za svako šifriranje
const sifrat = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(sodium.from_string(tajna), null, null, nonce, kljuc);
const paket = new Uint8Array([...nonce, ...sifrat]); // nonce ide na početak, nije tajan

// 3. Upload na QStorage (Teorija, pogl. 15). Izravni zahtjev, jer presigned URL na QStorageu vraća 403 (provjereno 4. 12. 2026.).
const s3 = new S3Client({
  endpoint: env.QSTORAGE_ENDPOINT,
  region: 'us-east-1', // QStorage nema regija, ali SDK traži neku vrijednost
  forcePathStyle: true, // adresa oblika endpoint/bucket/objekt
  credentials: { accessKeyId: env.QSTORAGE_ACCESS_KEY_ID, secretAccessKey: env.QSTORAGE_SECRET_ACCESS_KEY },
  requestChecksumCalculation: 'WHEN_REQUIRED', // ne dodaji AWS-ove kontrolne zbrojeve koje S3-kompatibilne pohrane često ne znaju
  responseChecksumValidation: 'WHEN_REQUIRED',
});
const lokacija = { Bucket: env.QSTORAGE_BUCKET, Key: `hello-vault/${sodium.to_hex(sodium.randombytes_buf(8))}.bin` }; // nasumično ime
await s3.send(new PutObjectCommand({ ...lokacija, Body: paket }));
console.log(`1-3. Šifrirano i spremljeno kao ${lokacija.Key} (${paket.length} B)`);

// 4. Download i dešifriranje istim ključem
const download = await s3.send(new GetObjectCommand(lokacija));
const skinuto = await download.Body.transformToByteArray();
const [skinutiNonce, skinutiSifrat] = [skinuto.slice(0, NONCE_BAJTOVA), skinuto.slice(NONCE_BAJTOVA)];
const otvoreno = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, skinutiSifrat, null, skinutiNonce, kljuc);
console.log('4.   Dešifrirano:', sodium.to_string(otvoreno));

// 5. Dokaz: QStorage vidi samo nečitljive bajtove, a kriva lozinka ne otvara ništa
console.log('5.   QStorage vidi:', sodium.to_hex(skinuto.slice(0, 32)), '...');
console.log('     Ima li "KANARINAC" u spremljenim bajtovima?', Buffer.from(skinuto).includes('KANARINAC'));
try {
  sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, skinutiSifrat, null, skinutiNonce, izvediKljuc('Marko123', sol));
  console.log('     Kriva lozinka je otvorila tajnu?! To se ne smije dogoditi.');
} catch {
  console.log('     Kriva lozinka: dešifriranje odbijeno (Poly1305 je otkrio krivi ključ).');
}
