// Binarni podaci (ključevi, šifrati) putuju u JSON-u kao base64; shema ih provjerava i pretvara u Uint8Array.
import { z } from 'zod';

/** Uint8Array → base64 (radi u Node.js i pregledniku). */
export const uBase64 = (b: Uint8Array): string => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};

/** base64 → Uint8Array. */
export const izBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Shema za base64 polje točne duljine u bajtovima. */
export const bajtovi = (duljina: number) =>
  z
    .base64()
    .transform(izBase64)
    .refine((b) => b.length === duljina, { message: `Očekivano ${duljina} B` });

/** Shema za base64 polje promjenjive duljine (šifrati), u granicama u bajtovima. */
export const bajtoviOdDo = (min: number, max: number) =>
  z
    .base64()
    .transform(izBase64)
    .refine((b) => b.length >= min && b.length <= max, { message: `Očekivano ${min}–${max} B` });
