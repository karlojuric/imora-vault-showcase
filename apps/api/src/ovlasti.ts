// Provjere uloga koje provodi poslužitelj (docs/dizajn/03-uloge-i-pristup.md). Povjerljivost ne ovisi o njima, ovlasti pisanja da.
import { and, eq } from 'drizzle-orm';
import { clanOrganizacije, clanstvoSefa, projekt, sef } from './baza/shema';
import type { Baza } from './baza/veza';

export class Odbijeno extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409, // 401 samo za servisne tokene; JWT odbija trebaPrijava
    poruka?: string,
  ) {
    super(
      poruka ??
        {
          400: 'Neispravan zahtjev',
          401: 'Potrebna prijava',
          403: 'Zabranjeno',
          404: 'Ne postoji',
          409: 'Sukob',
        }[status],
    );
  }
}

/** Uloga u organizaciji ili 404: tko nije član, ne saznaje ni da organizacija postoji. */
export const ulogaUOrganizaciji = async (
  db: Baza,
  organizacijaId: string,
  korisnikId: Uint8Array,
) => {
  const [r] = await db
    .select({ uloga: clanOrganizacije.uloga })
    .from(clanOrganizacije)
    .where(
      and(
        eq(clanOrganizacije.organizacijaId, organizacijaId),
        eq(clanOrganizacije.korisnikId, korisnikId),
      ),
    );
  if (!r) throw new Odbijeno(404);
  return r.uloga;
};

export const trebaVlasnika = async (db: Baza, organizacijaId: string, korisnikId: Uint8Array) => {
  if ((await ulogaUOrganizaciji(db, organizacijaId, korisnikId)) !== 'vlasnik')
    throw new Odbijeno(403);
};

/** Projekt i njegova organizacija, uz provjeru da je korisnik član organizacije. */
export const projektZaClana = async (db: Baza, projektId: string, korisnikId: Uint8Array) => {
  const [p] = await db.select().from(projekt).where(eq(projekt.id, projektId));
  if (!p) throw new Odbijeno(404);
  await ulogaUOrganizaciji(db, p.organizacijaId, korisnikId);
  return p;
};

/**
 * Sef, njegova organizacija i uloga korisnika u sefu. Tko nije u sefu dobije 404,
 * i kad je vlasnik organizacije: vlasnik ne vidi automatski sve sefove (dokument 3).
 */
export const sefZaClana = async (db: Baza, sefId: string, korisnikId: Uint8Array) => {
  const [r] = await db
    .select({ sef, uloga: clanstvoSefa.uloga, organizacijaId: projekt.organizacijaId })
    .from(sef)
    .innerJoin(
      clanstvoSefa,
      and(eq(clanstvoSefa.sefId, sef.id), eq(clanstvoSefa.korisnikId, korisnikId)),
    )
    .innerJoin(projekt, eq(projekt.id, sef.projektId))
    // i dalje član organizacije: tko je uklonjen iz organizacije, odmah gubi pristup preko poslužitelja,
    // iako stari ključ sefa još zna, sve dok administrator ne provede opoziv (dokument 3)
    .innerJoin(
      clanOrganizacije,
      and(
        eq(clanOrganizacije.organizacijaId, projekt.organizacijaId),
        eq(clanOrganizacije.korisnikId, korisnikId),
      ),
    )
    .where(eq(sef.id, sefId));
  if (!r) throw new Odbijeno(404);
  return r;
};

/** Isto, ali samo za administratora sefa. */
export const sefZaAdministratora = async (db: Baza, sefId: string, korisnikId: Uint8Array) => {
  const r = await sefZaClana(db, sefId, korisnikId);
  if (r.uloga !== 'administrator') throw new Odbijeno(403);
  return r;
};
