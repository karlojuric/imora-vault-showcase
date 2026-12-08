// Izvođenje ključeva korisnika iz lozinke i Secret Keya (ADR-0001, ADR-0004).
import sodium from 'libsodium-wrappers-sumo';

const KONTEKST = 'ImoraVlt'; // točno 8 znakova, zahtjev crypto_kdf

/** Secret Key: 32 nasumična bajta, nastaje na uređaju i nikad ne ide poslužitelju. */
export const generateSecretKey = (): Uint8Array => sodium.randombytes_buf(32);

/** Sol: 16 nasumičnih bajtova, javna, sprema se uz korisnika. */
export const generirajSol = (): Uint8Array =>
  sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);

export const deriveKeys = (lozinka: string, sol: Uint8Array, secretKey: Uint8Array) => {
  // ① lozinka + sol → Argon2id; parametri su zapisani ovdje, ne dolaze s poslužitelja (ADR-0004)
  const lozinkaKljuc = sodium.crypto_pwhash(
    32,
    lozinka,
    sol,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
  // ② Secret Key ulazi PRIJE račvanja, pa o njemu ovise i authKey i masterKey
  const korijenskiKljuc = sodium.crypto_generichash(32, lozinkaKljuc, secretKey);
  // ③ dva različita ključa iz jednog korijenskog
  const authKey = sodium.crypto_kdf_derive_from_key(32, 1, KONTEKST, korijenskiKljuc);
  const masterKey = sodium.crypto_kdf_derive_from_key(32, 2, KONTEKST, korijenskiKljuc);
  sodium.memzero(lozinkaKljuc);
  sodium.memzero(korijenskiKljuc);
  return { authKey, masterKey };
};

/** Na poslužitelju: sprema se samo hash authKeya. */
export const hashAuthKey = (authKey: Uint8Array): Uint8Array =>
  sodium.crypto_generichash(32, authKey, null);

/** Na poslužitelju: usporedba u konstantnom vremenu. */
export const provjeriAuthKey = (authKey: Uint8Array, spremljeniHash: Uint8Array): boolean =>
  sodium.memcmp(hashAuthKey(authKey), spremljeniHash);

/** Na poslužitelju: lažna, ali uvijek ista sol za nepostojeći e-mail (ne otkriva tko ima račun). */
export const laznaSol = (email: string, tajnaPosluzitelja: Uint8Array): Uint8Array =>
  sodium.crypto_generichash(sodium.crypto_pwhash_SALTBYTES, email, tajnaPosluzitelja);
