// Zajednički dijelovi paketa crypto: inicijalizacija, spajanje bajtova i format paketa [ver][nonce][šifrat+tag].
import sodium from 'libsodium-wrappers-sumo';

export const VERZIJA_FORMATA = 1;

/** Pozvati jednom pri pokretanju aplikacije, prije bilo koje druge funkcije. */
export const init = async (): Promise<void> => {
  await sodium.ready;
};

export const spoji = (...dijelovi: Uint8Array[]): Uint8Array => {
  const rezultat = new Uint8Array(dijelovi.reduce((n, d) => n + d.length, 0));
  let i = 0;
  for (const d of dijelovi) {
    rezultat.set(d, i);
    i += d.length;
  }
  return rezultat;
};

/** XChaCha20-Poly1305 s pridruženim podacima (AD). Vraća [1 B verzija][24 B nonce][šifrat + 16 B tag]. */
export const zakljucaj = (poruka: Uint8Array, kljuc: Uint8Array, ad: string): Uint8Array => {
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES); // 24 B
  const sifrat = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(poruka, ad, null, nonce, kljuc);
  return spoji(new Uint8Array([VERZIJA_FORMATA]), nonce, sifrat);
};

/** Obrnuto od zakljucaj. Baca grešku ako je ijedan bajt, ključ ili AD drugačiji. */
export const otkljucaj = (paket: Uint8Array, kljuc: Uint8Array, ad: string): Uint8Array => {
  if (paket[0] !== VERZIJA_FORMATA) throw new Error('Nepoznata verzija formata');
  const nonce = paket.subarray(1, 25);
  const sifrat = paket.subarray(25);
  return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, sifrat, ad, nonce, kljuc);
};

/** Usporedba u konstantnom vremenu, npr. zapamćenog i primljenog javnog ključa. */
export const jednakiBajtovi = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && sodium.memcmp(a, b);
