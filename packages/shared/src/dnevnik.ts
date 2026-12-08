// Dnevnik pristupa (FZ09, docs/dizajn/04-api-rute.md): tko je što napravio, nad kojim sefom i kada.
// Bilježi DA je netko pročitao sef, nikad ŠTO je u sefu (poslužitelj to ni ne zna).
import { z } from 'zod';
import { VELICINA } from './auth';
import { bajtovi } from './bajtovi';
import { UserIdHex } from './clanstvo';

/** Jedan popis radnji za bazu (pgEnum) i za klijente, da se ne razidu. */
export const RADNJE = [
  'prijava',
  'citanje_sefa',
  'izmjena_sefa',
  'dodavanje_clana',
  'opoziv_clana',
  'izrada_sefa',
  'brisanje_sefa',
  'dodavanje_u_organizaciju',
  'uklanjanje_iz_organizacije',
  'promjena_uloge',
  'preimenovanje_sefa',
  // servisni tokeni (ADR-0009)
  'citanje_tokenom',
  'izrada_tokena',
  'opoziv_tokena',
] as const;
export const Radnja = z.enum(RADNJE);
export type Radnja = z.infer<typeof Radnja>;

const datum = z.iso.date(); // YYYY-MM-DD

export const DnevnikUpit = z.object({
  od: datum.optional(),
  /** uključivo: cijeli taj dan */
  do: datum.optional(),
  korisnik: UserIdHex.optional(),
  /** za sljedeću stranicu: upisi stariji od ovog id-a */
  prije: z.coerce.number().int().positive().optional(),
  koliko: z.coerce.number().int().min(1).max(500).default(100),
});

const Osoba = z.object({ userId: bajtovi(VELICINA.userId), email: z.string() });

export const DnevnikUpis = z.object({
  id: z.int(),
  vrijeme: z.iso.datetime({ offset: true }),
  radnja: Radnja,
  korisnik: Osoba,
  /** na koga se radnja odnosi (dodani, uklonjeni, kome je promijenjena uloga) */
  cilj: Osoba.nullable(),
  /** naziv sefa poslužitelj ne zna (šifriran je): klijent ga dopiše iz svojih otključanih naziva */
  sefId: z.uuid().nullable(),
  verzija: z.int().nullable(),
  /** servisni token koji je čitao ili je napravljen/opozvan; naziv null ako je token u međuvremenu obrisan */
  token: z.object({ id: z.uuid(), naziv: z.string().nullable() }).nullable(),
});
