// Sheme zahtjeva i odgovora za prijavu (docs/dizajn/04-api-rute.md, odjeljak Prijava).
import { z } from 'zod';
import { bajtovi } from './bajtovi';

/** Veličine iz paketa crypto: [1 B ver][24 B nonce][32 B privatni ključ + 16 B tag]. */
export const VELICINA = { userId: 16, sol: 16, kljuc: 32, zakljucaniPrivatni: 73 } as const;

const email = z.email().transform((e) => e.toLowerCase());

export const SolZahtjev = z.object({ email });
export const SolOdgovor = z.object({ sol: bajtovi(VELICINA.sol) });

export const RegistracijaZahtjev = z.object({
  email,
  userId: bajtovi(VELICINA.userId),
  sol: bajtovi(VELICINA.sol),
  authKey: bajtovi(VELICINA.kljuc),
  javniKljuc: bajtovi(VELICINA.kljuc),
  zakljucaniPrivatni: bajtovi(VELICINA.zakljucaniPrivatni),
});

/**
 * Trajanje sesije u satima (dopuna ADR-0008). Web traži 1 h (zadano). CLI smije tražiti do radnog dana,
 * jer sesiju drži u keychainu sustava, a programer ne bi trebao upisivati lozinku svaki sat.
 * Gornja granica je na poslužitelju, pa je klijent ne može zaobići.
 */
export const SESIJA_SATI = { zadano: 1, najvise: 12 } as const;

export const PrijavaZahtjev = z.object({
  email,
  authKey: bajtovi(VELICINA.kljuc),
  trajanjeSati: z.int().min(1).max(SESIJA_SATI.najvise).default(SESIJA_SATI.zadano),
});
export const PrijavaOdgovor = z.object({
  token: z.string(),
  userId: bajtovi(VELICINA.userId),
  javniKljuc: bajtovi(VELICINA.kljuc),
  zakljucaniPrivatni: bajtovi(VELICINA.zakljucaniPrivatni),
});
