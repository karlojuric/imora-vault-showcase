// Koliko je šifrat sefa veći od sadržaja (ADR-0003, ADR-0006, packages/crypto/src/sef.ts):
// ① JSON se nadopuni (ISO/IEC 7816-4, barem 1 B) na višekratnik od 1 KiB, da veličina ne otkrije broj tajni;
// ② paket je [1 B verzija][24 B nonce][nadopunjeni šifrat][16 B Poly1305 oznaka] → još 41 B.
import { encryptVault, noviKljucSefa, type SadrzajSefa } from '@imora/crypto';

export const ZAGLAVLJE = 1 + 24 + 16;
export const BLOK = 1024;

/** Očekivana veličina paketa za JSON zadane duljine. */
export const ocekivaniPaket = (json: number) => ZAGLAVLJE + BLOK * Math.ceil((json + 1) / BLOK);

/** Sef s n tajni tipične duljine (naziv ~16 znakova, vrijednost ~70, kao connection string). */
export const primjerSefa = (n: number): SadrzajSefa => ({
  stavke: Array.from({ length: n }, (_, i) => ({
    naziv: `TAJNA_${String(i).padStart(4, '0')}_X`,
    vrijednost: `postgres://korisnik:${'x'.repeat(24)}@baza-${i}.interno:5432/app`,
    izmijenjeno: '2026-12-05T12:00:00.000Z',
  })),
});

export type RedVelicine = { tajni: number; json: number; paket: number; ocekivano: number };

export const izmjeriVelicine = (brojevi = [0, 1, 5, 10, 50, 200, 1000]): RedVelicine[] => {
  const kljuc = noviKljucSefa();
  return brojevi.map((tajni) => {
    const sadrzaj = primjerSefa(tajni);
    const json = new TextEncoder().encode(JSON.stringify(sadrzaj)).length;
    const paket = encryptVault(sadrzaj, kljuc, { vaultId: crypto.randomUUID(), verzija: 1 }).length;
    return { tajni, json, paket, ocekivano: ocekivaniPaket(json) };
  });
};
