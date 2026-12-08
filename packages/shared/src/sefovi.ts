// Sheme za organizacije, projekte i sefove (docs/dizajn/04-api-rute.md, odjeljci Organizacije i Sefovi).
import { z } from 'zod';
import { VELICINA } from './auth';
import { bajtovi, bajtoviOdDo } from './bajtovi';

/** Najmanji šifrat: [1 B ver][24 B nonce][16 B tag]; najveći paket sefa 1 MiB (dokument 4). */
export const SIFRAT = { min: 41, najveciNaziv: 1024, najveciPaket: 1024 * 1024 } as const;
/** crypto_box ključa sefa: [1 B ver][24 B nonce][32 B ključ + 16 B tag] (ADR-0002). */
export const VELICINA_ZAKLJUCANOG_KLJUCA = 73;

export const UlogaOrganizacije = z.enum(['vlasnik', 'clan']);
export const UlogaSefa = z.enum(['administrator', 'pisanje', 'citanje']);

// nazivi organizacije i projekta su svjesno čitljivi (ADR-0006), naziv sefa nije
const naziv = z.string().trim().min(1).max(100);

export const IdParam = z.object({ id: z.uuid() });

export const NovaOrganizacija = z.object({ naziv });
export const NoviClanOrganizacije = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
});
export const NoviProjekt = z.object({ naziv });

export const NoviSef = z.object({
  sefId: z.uuid(), // generira klijent, jer ID ulazi u AD šifrata prije slanja (ADR-0003)
  nazivSifrat: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciNaziv),
  zakljucaniKljuc: bajtovi(VELICINA_ZAKLJUCANOG_KLJUCA),
  paket: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciPaket),
});

export const NovaVerzija = z.object({
  verzija: z.int().min(2), // mora biti točno trenutna + 1, inače 409
  paket: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciPaket),
});

export const NoviNaziv = z.object({ nazivSifrat: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciNaziv) });

export const SefUPopisu = z.object({
  id: z.uuid(),
  nazivSifrat: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciNaziv),
  verzija: z.int(),
  generacijaKljuca: z.int(),
  uloga: UlogaSefa,
  zakljucaniKljuc: bajtovi(VELICINA_ZAKLJUCANOG_KLJUCA),
  dodao: bajtovi(VELICINA.userId),
  /** netko od članova više nije u organizaciji: administrator treba provesti opoziv */
  cekaOpoziv: z.boolean(),
});

export const SadrzajOdgovor = z.object({
  verzija: z.int(),
  paket: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciPaket),
});
