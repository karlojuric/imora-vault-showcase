// Šifrirani backup baze izvan stroja (deploy/backup.sh → QStorage).
//
// Zašto javni ključ: poslužitelj zna samo JAVNI ključ, pa backup može šifrirati, ali ga ne može otvoriti.
// Tko provali u stroj, ne čita stare backupe. Privatni ključ čuva vlasnik izvan stroja (u Vaultu i na papiru),
// jer ako se izgubi sam Vault, ključ za njegov backup ne smije biti samo u Vaultu.
//
// Format paketa: "IMORABK1" (8 B) | zapečaćeni ključ (crypto_box_seal, 80 B) | nonce (24 B) | šifrat + oznaka.
// Sadržaj je šifriran nasumičnim ključem (XChaCha20-Poly1305, isto kao sefovi), a taj ključ javnim ključem
// vlasnika. Baza već sadrži samo šifrate tajni; ovo dodatno skriva metapodatke (e-mailove, nazive projekata).
import sodium from 'libsodium-wrappers-sumo';

const OZNAKA = new TextEncoder().encode('IMORABK1');
const AD = 'imora:backup:v1';
// 32 B ključa + crypto_box_SEALBYTES (48 B: efemerni javni ključ i oznaka). Broj, a ne sodium.crypto_box_SEALBYTES:
// konstante libsodiuma postoje tek nakon sodium.ready, a ova se računa pri učitavanju modula.
export const ZAPECACENI = 32 + 48;

export const noviParBackupa = () => {
  const par = sodium.crypto_box_keypair();
  return { javni: sodium.to_base64(par.publicKey), privatni: sodium.to_base64(par.privateKey) };
};

/** Javni ključ iz privatnog (X25519), da se za obnovu ne mora čuvati oboje. */
export const javniIzPrivatnog = (privatni: Uint8Array) => sodium.crypto_scalarmult_base(privatni);

export const zapecati = (podaci: Uint8Array, javni: Uint8Array): Uint8Array => {
  const kljuc = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const sifrat = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(podaci, AD, null, nonce, kljuc);
  const zapecaceni = sodium.crypto_box_seal(kljuc, javni);
  sodium.memzero(kljuc);
  const paket = new Uint8Array(OZNAKA.length + ZAPECACENI + nonce.length + sifrat.length);
  paket.set(OZNAKA, 0);
  paket.set(zapecaceni, OZNAKA.length);
  paket.set(nonce, OZNAKA.length + ZAPECACENI);
  paket.set(sifrat, OZNAKA.length + ZAPECACENI + nonce.length);
  return paket;
};

export const otpecati = (paket: Uint8Array, privatni: Uint8Array): Uint8Array => {
  const n = OZNAKA.length;
  if (paket.length < n + ZAPECACENI + 24 + 16 || !sodium.memcmp(paket.slice(0, n), OZNAKA))
    throw new Error('Ovo nije backup Vaulta (IMORABK1)');
  let kljuc: Uint8Array;
  try {
    kljuc = sodium.crypto_box_seal_open(
      paket.slice(n, n + ZAPECACENI),
      javniIzPrivatnog(privatni),
      privatni,
    );
  } catch {
    throw new Error('Privatni ključ ne odgovara ovom backupu (ili je paket oštećen)');
  }
  const nonce = paket.slice(n + ZAPECACENI, n + ZAPECACENI + 24);
  try {
    return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
      null,
      paket.slice(n + ZAPECACENI + 24),
      AD,
      nonce,
      kljuc,
    );
  } catch {
    throw new Error('Backup je izmijenjen ili oštećen (oznaka se ne slaže)');
  } finally {
    sodium.memzero(kljuc);
  }
};

/**
 * Ime objekta na pohrani: dan u tjednu i mjesec. Najviše 7 + 12 objekata, bez brisanja starih
 * (pohrana nema popis objekata): svaki dan prepiše onaj od prije tjedan dana, a 1. u mjesecu i mjesečni.
 */
export const imenaBackupa = (datum: Date): string[] => {
  const dan = `backup/dan-${datum.getUTCDay()}.bin`;
  const mjesec = `backup/mjesec-${String(datum.getUTCMonth() + 1).padStart(2, '0')}.bin`;
  return datum.getUTCDate() === 1 ? [dan, mjesec] : [dan];
};
