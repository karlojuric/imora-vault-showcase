// Servisni token (ADR-0009): jedan niz znakova iz kojeg stroj izvodi sve što treba za čitanje jednog sefa.
//
//   imora_st_ + base64url( id tokena 16 B | sjeme 32 B | javni ključ administratora 32 B )
//
// Iz sjemena nastaju DVIJE stvari, odvojene kontekstom (domain separation):
//   - par ključeva X25519: privatnim se otvara ključ sefa koji je administrator zaključao za token;
//   - tajna za prijavu: šalje se poslužitelju, a on čuva samo njezin hash.
// Poslužitelj tako može provjeriti token, ali iz onoga što zna (javni ključ, hash) ne može doći do ključa sefa.
//
// Javni ključ administratora je u tokenu zato da stroj ne mora vjerovati poslužitelju koji mu je ključ
// zaključao: crypto_box se otvara samo ako ga je stvarno zaključao taj administrator. Bez toga bi poslužitelj
// mogao napraviti svoj sef s lažnim tajnama, zaključati ga za javni ključ tokena i podmetnuti ga stroju (S3).
import sodium from 'libsodium-wrappers-sumo';
import { spoji } from './osnova';

export const PREFIKS_TOKENA = 'imora_st_';
const KONTEKST_PRIJAVE = 'imora:token:prijava:v1'; // ključ za BLAKE2b: 16–64 B

export type ServisniToken = {
  /** UUID tokena (isti kao u bazi) */
  id: string;
  javni: Uint8Array;
  privatni: Uint8Array;
  /** šalje se u zaglavlju; poslužitelj čuva samo hashTajne */
  tajna: Uint8Array;
  hashTajne: Uint8Array;
  /** javni ključ administratora koji je zaključao ključ sefa za ovaj token */
  javniAdministratora: Uint8Array;
};

const uuidUBajtove = (id: string) => sodium.from_hex(id.replaceAll('-', ''));
const bajtoviUUuid = (b: Uint8Array) =>
  sodium.to_hex(b).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** Hash tajne: poslužitelj ga sprema pri izradi i uspoređuje pri svakom čitanju. */
export const hashTajneTokena = (tajna: Uint8Array) => sodium.crypto_generichash(32, tajna, null);

const izSjemena = (id: string, sjeme: Uint8Array, javniAdministratora: Uint8Array) => {
  const par = sodium.crypto_box_seed_keypair(sjeme);
  const tajna = sodium.crypto_generichash(32, sjeme, sodium.from_string(KONTEKST_PRIJAVE));
  return {
    id,
    javni: par.publicKey,
    privatni: par.privateKey,
    tajna,
    hashTajne: hashTajneTokena(tajna),
    javniAdministratora,
  };
};

/** Novi token: zapis se prikaže administratoru JEDNOM i nigdje se ne sprema. */
export const noviServisniToken = (javniAdministratora: Uint8Array) => {
  const id = crypto.randomUUID();
  const sjeme = sodium.randombytes_buf(32);
  const zapis =
    PREFIKS_TOKENA +
    sodium.to_base64(
      spoji(uuidUBajtove(id), sjeme, javniAdministratora),
      sodium.base64_variants.URLSAFE_NO_PADDING,
    );
  const token = izSjemena(id, sjeme, javniAdministratora);
  sodium.memzero(sjeme);
  return { zapis, token };
};

/** Zapis tokena (npr. iz varijable IMORA_TOKEN) u ključeve. Krivi zapis baca razumljivu grešku. */
export const procitajServisniToken = (zapis: string): ServisniToken => {
  const z = zapis.trim();
  if (!z.startsWith(PREFIKS_TOKENA))
    throw new Error(`Servisni token počinje s ${PREFIKS_TOKENA} (provjeri da je kopiran cijeli)`);
  let b: Uint8Array;
  try {
    b = sodium.from_base64(
      z.slice(PREFIKS_TOKENA.length),
      sodium.base64_variants.URLSAFE_NO_PADDING,
    );
  } catch {
    throw new Error('Servisni token je oštećen (nije base64url)');
  }
  if (b.length !== 80) throw new Error('Servisni token je oštećen ili nepotpun');
  return izSjemena(bajtoviUUuid(b.subarray(0, 16)), b.slice(16, 48), b.slice(48, 80));
};
