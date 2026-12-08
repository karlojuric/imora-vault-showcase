// Dnevnik pristupa (FZ09): vlasnik vidi cijelu organizaciju, administrator sefa samo svoj sef.
// Odgovor nosi e-mailove i ID-eve, a nazive sefova dopisuje klijent, jer ih poslužitelj ne zna (šifrirani su).
import { DnevnikUpit, IdParam, uBase64 } from '@imora/shared';
import { and, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import type { Ovisnosti } from '../aplikacija';
import { dnevnikPristupa, korisnik, servisniToken } from '../baza/shema';
import type { Baza } from '../baza/veza';
import { sefZaAdministratora, trebaVlasnika } from '../ovlasti';
import { tkoJe, trebaPrijava } from '../prijava';

const izHexa = (h: string) => new Uint8Array(Buffer.from(h, 'hex'));

/** Upisi koji zadovoljavaju uvjet, od najnovijeg, s e-mailom onoga tko je radio i onoga na koga se odnosi. */
const procitaj = async (
  db: Baza,
  uvjet: SQL | undefined,
  u: ReturnType<typeof DnevnikUpit.parse>,
) => {
  const cilj = alias(korisnik, 'cilj');
  const filtri = [
    uvjet,
    u.od ? gte(dnevnikPristupa.vrijeme, new Date(`${u.od}T00:00:00Z`)) : undefined,
    // "do" je uključiv: sve prije ponoći idućeg dana
    u.do
      ? lt(dnevnikPristupa.vrijeme, new Date(Date.parse(`${u.do}T00:00:00Z`) + 86_400_000))
      : undefined,
    u.korisnik ? eq(dnevnikPristupa.korisnikId, izHexa(u.korisnik)) : undefined,
    u.prije ? lt(dnevnikPristupa.id, u.prije) : undefined,
  ];
  const redovi = await db
    .select({
      d: dnevnikPristupa,
      email: korisnik.email,
      ciljEmail: cilj.email,
      nazivTokena: servisniToken.naziv,
    })
    .from(dnevnikPristupa)
    .innerJoin(korisnik, eq(korisnik.id, dnevnikPristupa.korisnikId))
    .leftJoin(cilj, eq(cilj.id, dnevnikPristupa.cilj))
    .leftJoin(servisniToken, eq(servisniToken.id, dnevnikPristupa.tokenId))
    .where(and(...filtri))
    .orderBy(desc(dnevnikPristupa.id))
    .limit(u.koliko);
  return redovi.map(({ d, email, ciljEmail, nazivTokena }) => ({
    id: d.id,
    vrijeme: d.vrijeme.toISOString(),
    radnja: d.radnja,
    korisnik: { userId: uBase64(d.korisnikId), email },
    cilj: d.cilj ? { userId: uBase64(d.cilj), email: ciljEmail ?? '(obrisan račun)' } : null,
    sefId: d.sefId,
    verzija: d.verzija,
    // naziv tokena čuva poslužitelj u čitljivom obliku (nije tajna, kao naziv projekta); null kad je obrisan
    token: d.tokenId ? { id: d.tokenId, naziv: nazivTokena } : null,
  }));
};

export const ruteDnevnika = async (app: FastifyInstance, { db }: Ovisnosti) => {
  app.addHook('preHandler', trebaPrijava);

  /** Cijela organizacija: samo vlasnik (dokument 3). */
  app.get('/organizacije/:id/dnevnik', async (req) => {
    const { id } = IdParam.parse(req.params);
    await trebaVlasnika(db, id, tkoJe(req));
    return procitaj(db, eq(dnevnikPristupa.organizacijaId, id), DnevnikUpit.parse(req.query));
  });

  /** Jedan sef: njegov administrator, i to samo dok je član (nečlan dobiva 404 kao i drugdje). */
  app.get('/sefovi/:id/dnevnik', async (req) => {
    const { id } = IdParam.parse(req.params);
    await sefZaAdministratora(db, id, tkoJe(req));
    return procitaj(db, eq(dnevnikPristupa.sefId, id), DnevnikUpit.parse(req.query));
  });
};
