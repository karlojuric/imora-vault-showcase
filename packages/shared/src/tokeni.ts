// Servisni tokeni (ADR-0009): stroj (radnik, CI, produkcijski poslužitelj) čita JEDAN sef bez lozinke i bez osobe.
// Token ima vlastiti par ključeva; ključ sefa za njega zaključa administrator, kao za novog člana.
// Poslužitelj zna samo javni ključ tokena i hash njegove tajne za prijavu, nikad privatni ključ.
import { z } from 'zod';
import { VELICINA } from './auth';
import { bajtovi, bajtoviOdDo } from './bajtovi';
import { SIFRAT, VELICINA_ZAKLJUCANOG_KLJUCA } from './sefovi';

export const TOKEN = {
  /** zadani rok: tromjesečna zamjena je razuman ritam za ključeve strojeva */
  zadanoDana: 90,
  najviseDana: 365,
  /** prefiks u zapisu tokena, da ga skeneri tajni (GitHub, gitleaks) lakše prepoznaju */
  prefiks: 'imora_st_',
} as const;

export const NoviToken = z.object({
  id: z.uuid(),
  naziv: z.string().trim().min(1).max(100),
  javniKljuc: bajtovi(VELICINA.kljuc),
  /** BLAKE2b tajne tokena: poslužitelj tajnu nikad ne vidi, ni pri izradi */
  hashTajne: bajtovi(32),
  zakljucaniKljuc: bajtovi(VELICINA_ZAKLJUCANOG_KLJUCA),
  /** generacija ključa sefa za koju je zaključan; nakon opoziva više ne vrijedi */
  generacija: z.int().min(1),
  dana: z.int().min(1).max(TOKEN.najviseDana).default(TOKEN.zadanoDana),
});

export const TokenUPopisu = z.object({
  id: z.uuid(),
  naziv: z.string(),
  napravio: z.string(), // e-mail administratora koji ga je napravio
  napravljen: z.iso.datetime({ offset: true }),
  istjece: z.iso.datetime({ offset: true }),
  zadnjaUpotreba: z.iso.datetime({ offset: true }).nullable(),
});

export const TokenParam = z.object({ id: z.uuid(), tokenId: z.uuid() });

/** Zaglavlje kojim se token predstavlja: x-imora-token: <id>.<tajna u base64url> (privatni ključ ne odlazi). */
export const ZAGLAVLJE_TOKENA = 'x-imora-token';

export const SefTokenomOdgovor = z.object({
  sefId: z.uuid(),
  verzija: z.int(),
  paket: bajtoviOdDo(SIFRAT.min, SIFRAT.najveciPaket),
  zakljucaniKljuc: bajtovi(VELICINA_ZAKLJUCANOG_KLJUCA),
});
