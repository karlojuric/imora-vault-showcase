// Par ključeva, sigurnosni broj i autentificirano dijeljenje ključa sefa (ADR-0002).
import sodium from 'libsodium-wrappers-sumo';
import { otkljucaj, spoji, VERZIJA_FORMATA, zakljucaj } from './osnova';

export const generirajParKljuceva = () => sodium.crypto_box_keypair(); // X25519: publicKey, privateKey

const adPrivatnog = (userId: Uint8Array) => `imora:v1|privkey|${sodium.to_hex(userId)}`;

export const zakljucajPrivatni = (
  privatni: Uint8Array,
  masterKey: Uint8Array,
  userId: Uint8Array,
) => zakljucaj(privatni, masterKey, adPrivatnog(userId));

export const otkljucajPrivatni = (paket: Uint8Array, masterKey: Uint8Array, userId: Uint8Array) =>
  otkljucaj(paket, masterKey, adPrivatnog(userId));

/** Provjera da poslužitelj nije podmetnuo tuđi javni ključ uz moj privatni. */
export const provjeriPar = (privatni: Uint8Array, javni: Uint8Array): boolean =>
  sodium.memcmp(sodium.crypto_scalarmult_base(privatni), javni);

export const otisak = (userId: Uint8Array, javni: Uint8Array): Uint8Array =>
  sodium.crypto_generichash(16, spoji(sodium.from_string('imora:v1|fp|'), userId, javni), null);

/** Isti broj na oba uređaja: otisci se slože uvijek istim redom. */
export const sigurnosniBroj = (otisakA: Uint8Array, otisakB: Uint8Array): string => {
  const [prvi, drugi] =
    sodium.compare(otisakA, otisakB) < 0 ? [otisakA, otisakB] : [otisakB, otisakA];
  const hex = sodium.to_hex(sodium.crypto_generichash(16, spoji(prvi, drugi), null));
  return hex.match(/.{4}/g)?.join(' ') ?? hex;
};

/** Ana → Marko: zaključa se Aninim privatnim i Markovim javnim ključem. Ukupno 73 B. */
export const zakljucajKljucSefa = (
  kljucSefa: Uint8Array,
  javniPrimatelja: Uint8Array,
  privatniPosiljatelja: Uint8Array,
) => {
  const nonce = sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES); // 24 B
  const kutija = sodium.crypto_box_easy(kljucSefa, nonce, javniPrimatelja, privatniPosiljatelja); // 32 + 16 B
  return spoji(new Uint8Array([VERZIJA_FORMATA]), nonce, kutija);
};

/** Marko otvara Aninim javnim ključem. Uspije samo ako je kutiju stvarno zaključala Ana. */
export const otkljucajKljucSefa = (
  paket: Uint8Array,
  javniPosiljatelja: Uint8Array,
  privatniPrimatelja: Uint8Array,
) => {
  if (paket[0] !== VERZIJA_FORMATA) throw new Error('Nepoznata verzija formata');
  return sodium.crypto_box_open_easy(
    paket.subarray(25),
    paket.subarray(1, 25),
    javniPosiljatelja,
    privatniPrimatelja,
  );
};

/**
 * Zapečaćena kutija (crypto_box_seal): šifra za primatelja bez ključa pošiljatelja; jednokratni par ključeva
 * se baci odmah nakon šifriranja, pa ni pošiljatelj poslije ne može otvoriti poruku. Ovako GitHub prima tajne
 * za Actions: šifriraju se javnim ključem repoa, a vrijednost u otvorenom obliku ne putuje ni preko TLS-a.
 */
export const zapecati = (poruka: Uint8Array, javniPrimatelja: Uint8Array): Uint8Array =>
  sodium.crypto_box_seal(poruka, javniPrimatelja);
