// Javni ključevi, članstvo u sefu i opoziv (docs/dizajn/04-api-rute.md, FZ05, FZ06; ADR-0002, dokument 3).
// Poslužitelj ovdje nikad ne vidi ključ sefa: dobiva ga samo zaključanog (crypto_box) za svakog člana posebno.
import { nasumicnoImeObjekta } from '@imora/crypto';
import {
  ClanParam,
  IdParam,
  JavniKljucUpit,
  NovaUlogaSefa,
  NoviClanSefa,
  Opoziv,
  uBase64,
} from '@imora/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import type { Ovisnosti } from '../aplikacija';
import {
  clanOrganizacije,
  clanstvoSefa,
  dnevnikPristupa,
  korisnik,
  sef,
  servisniToken,
} from '../baza/shema';
import { Odbijeno, sefZaAdministratora, sefZaClana } from '../ovlasti';
import { tkoJe, trebaPrijava } from '../prijava';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const izHexa = (h: string) => new Uint8Array(Buffer.from(h, 'hex'));

/** Je li korisnik član organizacije (preduvjet za ulazak u sef). */
const uOrganizaciji = async (db: Ovisnosti['db'], organizacijaId: string, korisnikId: Uint8Array) =>
  (
    await db
      .select({ k: clanOrganizacije.korisnikId })
      .from(clanOrganizacije)
      .where(
        and(
          eq(clanOrganizacije.organizacijaId, organizacijaId),
          eq(clanOrganizacije.korisnikId, korisnikId),
        ),
      )
  ).length > 0;

export const ruteClanstva = async (app: FastifyInstance, { db, pohrana }: Ovisnosti) => {
  app.addHook('preHandler', trebaPrijava);

  const obrisiTiho = (ime: string) =>
    pohrana.obrisi(ime).catch((e) => app.log.warn({ e }, 'stari objekt nije obrisan'));

  /**
   * Javni ključ osobe po e-mailu ili userId-u, samo ako dijelimo organizaciju.
   * Klijent ga NE prihvaća naslijepo: uspoređuje ga sa zapamćenim ili traži usporedbu sigurnosnog broja (ADR-0002).
   */
  app.get('/korisnici/javni-kljuc', async (req) => {
    const upit = JavniKljucUpit.parse(req.query);
    const ja = tkoJe(req);
    const [k] = await db
      .select()
      .from(korisnik)
      .where(
        upit.email ? eq(korisnik.email, upit.email) : eq(korisnik.id, izHexa(upit.userId ?? '')),
      );
    // Ista poruka za "nema računa" i "nema zajedničke organizacije": preko ove rute se ne može
    // provjeravati tko ima račun u Imori (nabrajanje korisnika).
    const nijeUOrganizaciji =
      'Ta osoba nije član ove organizacije. Vlasnik je prvo dodaje u organizaciju.';
    if (!k) throw new Odbijeno(404, nijeUOrganizaciji);
    // dijelimo li barem jednu organizaciju? (inače nema razloga da znam za tu osobu)
    const moje = alias(clanOrganizacije, 'moje');
    const [zajednicka] = await db
      .select({ id: moje.organizacijaId })
      .from(moje)
      .innerJoin(
        clanOrganizacije,
        and(
          eq(clanOrganizacije.organizacijaId, moje.organizacijaId),
          eq(clanOrganizacije.korisnikId, k.id),
        ),
      )
      .where(eq(moje.korisnikId, ja))
      .limit(1);
    if (!zajednicka) throw new Odbijeno(404, nijeUOrganizaciji);
    return { userId: uBase64(k.id), email: k.email, javniKljuc: uBase64(k.javniKljuc) };
  });

  app.get('/sefovi/:id/clanovi', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { organizacijaId } = await sefZaClana(db, id, tkoJe(req));
    const redovi = await db
      .select({
        c: clanstvoSefa,
        email: korisnik.email,
        javniKljuc: korisnik.javniKljuc,
        org: clanOrganizacije.korisnikId,
      })
      .from(clanstvoSefa)
      .innerJoin(korisnik, eq(korisnik.id, clanstvoSefa.korisnikId))
      .leftJoin(
        clanOrganizacije,
        and(
          eq(clanOrganizacije.organizacijaId, organizacijaId),
          eq(clanOrganizacije.korisnikId, clanstvoSefa.korisnikId),
        ),
      )
      .where(eq(clanstvoSefa.sefId, id));
    return redovi.map((r) => ({
      userId: uBase64(r.c.korisnikId),
      email: r.email,
      uloga: r.c.uloga,
      javniKljuc: uBase64(r.javniKljuc),
      generacijaKljuca: r.c.generacijaKljuca,
      dodao: uBase64(r.c.dodao),
      uOrganizaciji: r.org !== null,
    }));
  });

  /** Dodavanje člana u sef: administrator šalje ključ sefa zaključan za primatelja (crypto_box, ADR-0002). */
  app.post('/sefovi/:id/clanovi', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const z = NoviClanSefa.parse(req.body);
    const ja = tkoJe(req);
    const { sef: s, organizacijaId } = await sefZaAdministratora(db, id, ja);
    if (!(await uOrganizaciji(db, organizacijaId, z.userId)))
      throw new Odbijeno(404, 'Osoba nije član organizacije');
    const upisano = await db.transaction(async (tx) => {
      const r = await tx
        .insert(clanstvoSefa)
        .values({
          sefId: id,
          korisnikId: z.userId,
          uloga: z.uloga,
          zakljucaniKljuc: z.zakljucaniKljuc,
          generacijaKljuca: s.generacijaKljuca, // ključ trenutne generacije
          dodao: ja,
        })
        .onConflictDoNothing()
        .returning();
      if (r.length > 0)
        await tx.insert(dnevnikPristupa).values({
          organizacijaId,
          korisnikId: ja,
          radnja: 'dodavanje_clana',
          sefId: id,
          cilj: z.userId,
        });
      return r.length > 0;
    });
    if (!upisano) throw new Odbijeno(409, 'Već je član sefa');
    return reply.code(201).send({ ok: true });
  });

  /** Promjena uloge. Ključ sefa se ne mijenja; sef ne smije ostati bez administratora. */
  app.patch('/sefovi/:id/clanovi/:userId', async (req) => {
    const { id, userId } = ClanParam.parse(req.params);
    const { uloga } = NovaUlogaSefa.parse(req.body);
    const ja = tkoJe(req);
    const { organizacijaId } = await sefZaAdministratora(db, id, ja);
    const ciljId = izHexa(userId);
    const clanovi = await db.select().from(clanstvoSefa).where(eq(clanstvoSefa.sefId, id));
    const cilj = clanovi.find((c) => hex(c.korisnikId) === userId);
    if (!cilj) throw new Odbijeno(404);
    const administratoraNakon = clanovi.filter((c) =>
      c === cilj ? uloga === 'administrator' : c.uloga === 'administrator',
    ).length;
    if (administratoraNakon === 0)
      throw new Odbijeno(409, 'Sef mora imati barem jednog administratora');
    await db.transaction(async (tx) => {
      await tx
        .update(clanstvoSefa)
        .set({ uloga })
        .where(and(eq(clanstvoSefa.sefId, id), eq(clanstvoSefa.korisnikId, ciljId)));
      await tx.insert(dnevnikPristupa).values({
        organizacijaId,
        korisnikId: ja,
        radnja: 'promjena_uloge',
        sefId: id,
        cilj: ciljId,
      });
    });
    return { ok: true };
  });

  /**
   * Opoziv (dokument 3, hijerarhija ključeva): uklonjeni izlaze, a sve ostalo dobiva novi ključ sefa.
   * Redoslijed kao pri spremanju verzije: novi objekt → jedna transakcija → brisanje starog objekta.
   */
  app.post('/sefovi/:id/opoziv', async (req) => {
    const { id } = IdParam.parse(req.params);
    const z = Opoziv.parse(req.body);
    const ja = tkoJe(req);
    const { sef: s, organizacijaId } = await sefZaAdministratora(db, id, ja);
    if (z.generacija !== s.generacijaKljuca + 1 || z.verzija !== s.verzija + 1)
      throw new Odbijeno(409);

    const clanovi = await db.select().from(clanstvoSefa).where(eq(clanstvoSefa.sefId, id));
    const svi = new Set(clanovi.map((c) => hex(c.korisnikId)));
    const uklonjeni = new Set(z.uklonjeni.map(hex));
    if ([...uklonjeni].some((u) => !svi.has(u)))
      throw new Odbijeno(400, 'Uklonjeni nije član sefa');
    if (uklonjeni.has(hex(ja)))
      throw new Odbijeno(400, 'Administrator koji provodi opoziv ostaje u sefu');
    // novi zaključani ključevi moraju pokriti TOČNO sve preostale: nitko ne smije ostati sa starim ključem ni bez ključa
    const preostali = [...svi].filter((u) => !uklonjeni.has(u)).sort();
    const pokriveni = [...new Set(z.kljucevi.map((k) => hex(k.userId)))].sort();
    if (pokriveni.length !== z.kljucevi.length || preostali.join() !== pokriveni.join())
      throw new Odbijeno(400, 'Novi ključevi ne pokrivaju točno preostale članove');

    const novi = nasumicnoImeObjekta();
    await pohrana.spremi(novi, z.paket);
    try {
      await db.transaction(async (tx) => {
        const promijenjeno = await tx
          .update(sef)
          .set({
            verzija: z.verzija,
            generacijaKljuca: z.generacija,
            objekt: novi,
            velicina: z.paket.length,
            nazivSifrat: z.nazivSifrat,
            izmijenjen: new Date(),
          })
          .where(
            and(
              eq(sef.id, id),
              eq(sef.verzija, s.verzija),
              eq(sef.generacijaKljuca, s.generacijaKljuca),
            ),
          )
          .returning({ id: sef.id });
        if (promijenjeno.length === 0) throw new Odbijeno(409); // netko je bio brži: cijela transakcija se poništava
        await tx
          .delete(clanstvoSefa)
          .where(and(eq(clanstvoSefa.sefId, id), inArray(clanstvoSefa.korisnikId, z.uklonjeni)));
        for (const k of z.kljucevi)
          await tx
            .update(clanstvoSefa)
            .set({ zakljucaniKljuc: k.zakljucaniKljuc, generacijaKljuca: z.generacija, dodao: ja })
            .where(and(eq(clanstvoSefa.sefId, id), eq(clanstvoSefa.korisnikId, k.userId)));
        // jedan upis po uklonjenom: u dnevniku se vidi koga je tko opozvao
        await tx.insert(dnevnikPristupa).values(
          z.uklonjeni.map((cilj) => ({
            organizacijaId,
            korisnikId: ja,
            radnja: 'opoziv_clana' as const,
            sefId: id,
            verzija: z.verzija,
            cilj,
          })),
        );
        // servisni tokeni imaju stari ključ sefa, a novi im administrator ne može sigurno zaključati
        // (javni ključ tokena dao bi mu poslužitelj): brišu se, a administrator napravi nove (ADR-0009)
        const tokeni = await tx
          .delete(servisniToken)
          .where(eq(servisniToken.sefId, id))
          .returning({ id: servisniToken.id });
        if (tokeni.length)
          await tx.insert(dnevnikPristupa).values(
            tokeni.map((t) => ({
              organizacijaId,
              korisnikId: ja,
              radnja: 'opoziv_tokena' as const,
              sefId: id,
              verzija: z.verzija,
              tokenId: t.id,
            })),
          );
      });
    } catch (e) {
      await obrisiTiho(novi);
      throw e;
    }
    await obrisiTiho(s.objekt);
    return { verzija: z.verzija, generacija: z.generacija };
  });
};
