// Šifriranje cijelog sefa kao jednog paketa s AD-om i paddingom (ADR-0003, ADR-0006).
import sodium from 'libsodium-wrappers-sumo';
import { otkljucaj, zakljucaj } from './osnova';

export type SadrzajSefa = { stavke: { naziv: string; vrijednost: string; izmijenjeno: string }[] };
type Kontekst = { vaultId: string; verzija: number };

const BLOK = 1024; // padding na višekratnik od 1 KiB
const adSefa = ({ vaultId, verzija }: Kontekst) => `imora:v1|vault:${vaultId}|ver:${verzija}`;

export const noviKljucSefa = (): Uint8Array => sodium.crypto_aead_xchacha20poly1305_ietf_keygen();

export const encryptVault = (
  sadrzaj: SadrzajSefa,
  kljucSefa: Uint8Array,
  k: Kontekst,
): Uint8Array => {
  const json = sodium.from_string(JSON.stringify(sadrzaj));
  const nadopunjeno = sodium.pad(json, BLOK); // ① veličina ne otkriva broj tajni
  return zakljucaj(nadopunjeno, kljucSefa, adSefa(k)); // ② ID sefa i verzija vezani uz šifrat
};

export const decryptVault = (
  paket: Uint8Array,
  kljucSefa: Uint8Array,
  k: Kontekst,
): SadrzajSefa => {
  const otvoreno = otkljucaj(paket, kljucSefa, adSefa(k)); // baca grešku na svaku izmjenu
  return JSON.parse(sodium.to_string(sodium.unpad(otvoreno, BLOK)));
};

export const zakljucajNaziv = (naziv: string, kljucSefa: Uint8Array, vaultId: string): Uint8Array =>
  zakljucaj(sodium.from_string(naziv), kljucSefa, `imora:v1|vaultname:${vaultId}`);

export const otkljucajNaziv = (paket: Uint8Array, kljucSefa: Uint8Array, vaultId: string): string =>
  sodium.to_string(otkljucaj(paket, kljucSefa, `imora:v1|vaultname:${vaultId}`));

/** Nasumično ime objekta na QStorageu, novo za svaku verziju. */
export const nasumicnoImeObjekta = (): string =>
  `v/${sodium.to_hex(sodium.randombytes_buf(16))}.bin`;
