// Organizacije, članovi organizacije i projekti (docs/dizajn/04-api-rute.md, FZ01, FZ03).
import {
  ClanParam,
  IdParam,
  NovaOrganizacija,
  NoviClanOrganizacije,
  NoviProjekt,
  uBase64,
} from '@imora/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Ovisnosti } from '../aplikacija';
import { clanOrganizacije, dnevnikPristupa, korisnik, organizacija, projekt } from '../baza/shema';
import { Odbijeno, trebaVlasnika, ulogaUOrganizaciji } from '../ovlasti';
import { tkoJe, trebaPrijava } from '../prijava';

export const ruteOrganizacija = async (app: FastifyInstance, { db }: Ovisnosti) => {
  app.addHook('preHandler', trebaPrijava);

  app.post('/organizacije', async (req, reply) => {
    const { naziv } = NovaOrganizacija.parse(req.body);
    const ja = tkoJe(req);
    // organizacija i vlasnik nastaju zajedno ili nikako
    const org = await db.transaction(async (tx) => {
      const [o] = await tx.insert(organizacija).values({ naziv }).returning();
      if (!o) throw new Error('Organizacija nije upisana');
      await tx
        .insert(clanOrganizacije)
        .values({ organizacijaId: o.id, korisnikId: ja, uloga: 'vlasnik' });
      return o;
    });
    return reply.code(201).send({ id: org.id, naziv: org.naziv, uloga: 'vlasnik' });
  });

  app.get('/organizacije', async (req) =>
    db
      .select({ id: organizacija.id, naziv: organizacija.naziv, uloga: clanOrganizacije.uloga })
      .from(clanOrganizacije)
      .innerJoin(organizacija, eq(organizacija.id, clanOrganizacije.organizacijaId))
      .where(eq(clanOrganizacije.korisnikId, tkoJe(req))),
  );

  app.post('/organizacije/:id/clanovi', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const { email } = NoviClanOrganizacije.parse(req.body);
    const ja = tkoJe(req);
    await trebaVlasnika(db, id, ja);
    const [k] = await db
      .select({ id: korisnik.id })
      .from(korisnik)
      .where(eq(korisnik.email, email));
    // osoba se prvo mora registrirati: Imora ne šalje pozivnice e-mailom
    if (!k)
      throw new Odbijeno(
        404,
        'Nema računa s tim e-mailom. Osoba se prvo mora registrirati u Imori.',
      );
    const upisano = await db.transaction(async (tx) => {
      const r = await tx
        .insert(clanOrganizacije)
        .values({ organizacijaId: id, korisnikId: k.id, uloga: 'clan' })
        .onConflictDoNothing()
        .returning();
      if (r.length > 0)
        await tx.insert(dnevnikPristupa).values({
          organizacijaId: id,
          korisnikId: ja,
          radnja: 'dodavanje_u_organizaciju',
          cilj: k.id,
        });
      return r;
    });
    if (upisano.length === 0) throw new Odbijeno(409, 'Ta osoba je već član organizacije');
    return reply.code(201).send({ ok: true });
  });

  app.get('/organizacije/:id/clanovi', async (req) => {
    const { id } = IdParam.parse(req.params);
    await ulogaUOrganizaciji(db, id, tkoJe(req));
    const redovi = await db
      .select({ userId: korisnik.id, email: korisnik.email, uloga: clanOrganizacije.uloga })
      .from(clanOrganizacije)
      .innerJoin(korisnik, eq(korisnik.id, clanOrganizacije.korisnikId))
      .where(eq(clanOrganizacije.organizacijaId, id));
    return redovi.map((r) => ({ ...r, userId: uBase64(r.userId) }));
  });

  /**
   * Uklanjanje člana organizacije. Odmah gubi pristup svim sefovima organizacije preko poslužitelja,
   * a sefovi u kojima je bio označe se kao "čeka opoziv", jer stari ključ sefa i dalje zna (dokument 3).
   */
  app.delete('/organizacije/:id/clanovi/:userId', async (req) => {
    const { id, userId } = ClanParam.parse(req.params);
    const ja = tkoJe(req);
    await trebaVlasnika(db, id, ja);
    const ciljId = new Uint8Array(Buffer.from(userId, 'hex'));
    const [cilj] = await db
      .select({ uloga: clanOrganizacije.uloga })
      .from(clanOrganizacije)
      .where(and(eq(clanOrganizacije.organizacijaId, id), eq(clanOrganizacije.korisnikId, ciljId)));
    if (!cilj) throw new Odbijeno(404);
    if (cilj.uloga === 'vlasnik') throw new Odbijeno(403, 'Vlasnik se ne može ukloniti');
    await db.transaction(async (tx) => {
      await tx
        .delete(clanOrganizacije)
        .where(
          and(eq(clanOrganizacije.organizacijaId, id), eq(clanOrganizacije.korisnikId, ciljId)),
        );
      await tx.insert(dnevnikPristupa).values({
        organizacijaId: id,
        korisnikId: ja,
        radnja: 'uklanjanje_iz_organizacije',
        cilj: ciljId,
      });
    });
    return { ok: true };
  });

  app.post('/organizacije/:id/projekti', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const { naziv } = NoviProjekt.parse(req.body);
    await trebaVlasnika(db, id, tkoJe(req));
    const [p] = await db.insert(projekt).values({ organizacijaId: id, naziv }).returning();
    return reply.code(201).send({ id: p?.id, naziv: p?.naziv });
  });

  app.get('/organizacije/:id/projekti', async (req) => {
    const { id } = IdParam.parse(req.params);
    await ulogaUOrganizaciji(db, id, tkoJe(req));
    return db
      .select({ id: projekt.id, naziv: projekt.naziv })
      .from(projekt)
      .where(eq(projekt.organizacijaId, id));
  });
};
