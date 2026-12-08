// Sheme za javne ključeve, članstvo u sefu i opoziv (docs/dizajn/04-api-rute.md, FZ05, FZ06; ADR-0002).
import { z } from 'zod';
import { VELICINA } from './auth';
import { bajtovi, bajtoviOdDo } from './bajtovi';
import { SIFRAT, UlogaOrganizacije, UlogaSefa, VELICINA_ZAKLJUCANOG_KLJUCA } from './sefovi';

/** userId u adresi (query, params) piše se heksadecimalno: base64 ima znakove koje URL ne voli. */
export const UserIdHex = z.string().regex(/^[0-9a-f]{32}$/, 'userId: 32 heksadecimalna znaka');

export const JavniKljucUpit = z
  .object({
    email: z
      .email()
      .transform((e) => e.toLowerCase())
      .optional(),
    userId: UserIdHex.optional(),
  })
  .refine((u) => (u.email ? 1 : 0) + (u.userId ? 1 : 0) === 1, {
    message: 'Točno jedno od: email, userId',
  });

export const JavniKljucOdgovor = z.object({
  userId: bajtovi(VELICINA.userId),
  email: z.string(),
  javniKljuc: bajtovi(VELICINA.kljuc),
});

export const ClanOrganizacijeOdgovor = z.object({
  userId: bajtovi(VELICINA.userId),
  email: z.string(),
  uloga: UlogaOrganizacije,
});

export const ClanParam = z.object({ id: z.uuid(), userId: UserIdHex });

export const NoviClanSefa = z.object({
  userId: bajtovi(VELICINA.userId),
  uloga: UlogaSefa,
  zakljucaniKljuc: bajtovi(VELICINA_ZAKLJUCANOG_KLJUCA), // crypto_box: ključ sefa za njegov javni ključ, mojim privatnim
});

export const NovaUlogaSefa = z.object({ uloga: UlogaSefa });

export const ClanSefaOdgovor = z.object({
  userId: bajtovi(VELICINA.userId),
  email: z.string(),
  uloga: UlogaSefa,
  javniKljuc: bajtovi(VELICINA.kljuc),
  generacijaKljuca: z.int(),
  dodao: bajtovi(VELICINA.userId),
  /** false: uklonjen iz organizacije, a još je u sefu, dakle sef čeka opoziv (dokument 3) */
  uOrganizaciji: z.boolean(),
});

/** Opoziv: sve novo odjednom. Poslužitelj odbija ako novi ključevi ne pokrivaju točno sve preostale članove. */
export const Opoziv = z.object({
  uklonjeni: z.array(bajtovi(VELICINA.userId)).min(1),
  generacija: z.int().min(2),
  verzija: z.int().min(2),
  paket: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciPaket),
  nazivSifrat: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciNaziv),
  kljucevi: z
    .array(
      z.object({
        userId: bajtovi(VELICINA.userId),
        zakljucaniKljuc: bajtovi(VELICINA_ZAKLJUCANOG_KLJUCA),
      }),
    )
    .min(1),
});
