// Zapis Secret Keya za ljude: komplet za hitne slučajeve i ručni unos na novom uređaju (ADR-0001).

const PREFIKS = 'IMORA';

/** 32 B → "IMORA-1a2b3c4d-…" (8 skupina po 8 heksadecimalnih znakova). */
export const zapisiSecretKey = (kljuc: Uint8Array): string => {
  const hex = Array.from(kljuc, (b) => b.toString(16).padStart(2, '0')).join('');
  return [PREFIKS, ...(hex.match(/.{8}/g) ?? [])].join('-');
};

/** Obrnuto, uz toleranciju na razmake, crtice i velika slova; pogrešan unos baca grešku. */
export const procitajSecretKey = (tekst: string): Uint8Array => {
  const hex = tekst
    .trim()
    .toLowerCase()
    .replace(/^imora/, '')
    .replace(/[\s-]/g, '');
  if (!/^[0-9a-f]{64}$/.test(hex))
    throw new Error('Secret Key nije ispravan: očekuje se 64 heksadecimalna znaka');
  return Uint8Array.from(hex.match(/.{2}/g) ?? [], (h) => Number.parseInt(h, 16));
};
