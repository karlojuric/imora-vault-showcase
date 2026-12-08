// Sefovi i njihov šifrirani sadržaj (docs/dizajn/04-api-rute.md, FZ03, FZ04). Poslužitelj nikad ne vidi ključ sefa.
import { nasumicnoImeObjekta } from '@imora/crypto';
import { IdParam, NovaVerzija, NoviNaziv, NoviSef, uBase64 } from '@imora/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Ovisnosti } from '../aplikacija';
import { clanOrganizacije, clanstvoSefa, dnevnikPristupa, sef } from '../baza/shema';
import { Odbijeno, projektZaClana, sefZaClana } from '../ovlasti';
import { tkoJe, trebaPrijava } from '../prijava';

export const ruteSefova = async (app: FastifyInstance, { db, pohrana }: Ovisnosti) => {
  app.addHook('preHandler', trebaPrijava);

  /** Brisanje starog objekta ide nakon transakcije; ako ne uspije, ostaje smeće, ali nikad gubitak podataka. */
  const obrisiTiho = (ime: string) =>
    pohrana.obrisi(ime).catch((e) => app.log.warn({ e }, 'stari objekt nije obrisan'));

  app.post('/projekti/:id/sefovi', async (req, reply) => {
    const { id: projektId } = IdParam.parse(req.params);
    const z = NoviSef.parse(req.body);
    const ja = tkoJe(req);
    const p = await projektZaClana(db, projektId, ja); // svaki član organizacije smije napraviti sef

    const objekt = nasumicnoImeObjekta();
    await pohrana.spremi(objekt, z.paket); // 1. prvo šifrat na QStorage
    try {
      await db.transaction(async (tx) => {
        // 2. zatim u jednoj transakciji sef, autor kao administrator i upis u dnevnik
        await tx.insert(sef).values({
          id: z.sefId,
          projektId,
          nazivSifrat: z.nazivSifrat,
          verzija: 1,
          objekt,
          velicina: z.paket.length,
        });
        await tx.insert(clanstvoSefa).values({
          sefId: z.sefId,
          korisnikId: ja,
          uloga: 'administrator',
          zakljucaniKljuc: z.zakljucaniKljuc, // autor je ključ zaključao sam sebi
          generacijaKljuca: 1,
          dodao: ja,
        });
        await tx.insert(dnevnikPristupa).values({
          organizacijaId: p.organizacijaId,
          korisnikId: ja,
          radnja: 'izrada_sefa',
          sefId: z.sefId,
          verzija: 1,
        });
      });
    } catch (e) {
      await obrisiTiho(objekt); // transakcija nije prošla: objekt nikome ne pripada
      if ((e as { cause?: { code?: string } }).cause?.code === '23505') throw new Odbijeno(409); // isti sefId
      throw e;
    }
    return reply.code(201).send({ id: z.sefId, verzija: 1 });
  });

  app.get('/projekti/:id/sefovi', async (req) => {
    const { id: projektId } = IdParam.parse(req.params);
    const ja = tkoJe(req);
    // samo sefovi u kojima sam, s mojim zaključanim ključem
    const redovi = await db
      .select({ sef, clanstvo: clanstvoSefa })
      .from(sef)
      .innerJoin(clanstvoSefa, and(eq(clanstvoSefa.sefId, sef.id), eq(clanstvoSefa.korisnikId, ja)))
      .where(eq(sef.projektId, projektId));
    // sefovi u kojima je netko tko više nije u organizaciji: čekaju opoziv
    const p = await projektZaClana(db, projektId, ja);
    const cekaju = await db
      .selectDistinct({ sefId: clanstvoSefa.sefId })
      .from(clanstvoSefa)
      .innerJoin(sef, eq(sef.id, clanstvoSefa.sefId))
      .leftJoin(
        clanOrganizacije,
        and(
          eq(clanOrganizacije.organizacijaId, p.organizacijaId),
          eq(clanOrganizacije.korisnikId, clanstvoSefa.korisnikId),
        ),
      )
      .where(and(eq(sef.projektId, projektId), isNull(clanOrganizacije.korisnikId)));
    const cekaOpoziv = new Set(cekaju.map((c) => c.sefId));
    return redovi.map(({ sef: s, clanstvo: c }) => ({
      id: s.id,
      nazivSifrat: uBase64(s.nazivSifrat),
      verzija: s.verzija,
      generacijaKljuca: s.generacijaKljuca,
      uloga: c.uloga,
      zakljucaniKljuc: uBase64(c.zakljucaniKljuc),
      dodao: uBase64(c.dodao),
      cekaOpoziv: cekaOpoziv.has(s.id),
    }));
  });

  app.get('/sefovi/:id/sadrzaj', async (req) => {
    const { id } = IdParam.parse(req.params);
    const ja = tkoJe(req);
    const { sef: s, organizacijaId } = await sefZaClana(db, id, ja);
    const paket = await pohrana.dohvati(s.objekt);
    await db.insert(dnevnikPristupa).values({
      organizacijaId,
      korisnikId: ja,
      radnja: 'citanje_sefa',
      sefId: id,
      verzija: s.verzija,
    });
    return { verzija: s.verzija, paket: uBase64(paket) };
  });

  app.put('/sefovi/:id/sadrzaj', async (req) => {
    const { id } = IdParam.parse(req.params);
    const z = NovaVerzija.parse(req.body);
    const ja = tkoJe(req);
    const { sef: s, uloga, organizacijaId } = await sefZaClana(db, id, ja);
    if (uloga === 'citanje') throw new Odbijeno(403);
    if (z.verzija !== s.verzija + 1) throw new Odbijeno(409); // netko je spremio u međuvremenu

    const novi = nasumicnoImeObjekta();
    await pohrana.spremi(novi, z.paket); // 1. novi objekt pod novim imenom; stari i dalje vrijedi
    const uspjelo = await db.transaction(async (tx) => {
      // 2. "where verzija = n" štiti od utrke dvaju istodobnih spremanja
      const promijenjeno = await tx
        .update(sef)
        .set({ verzija: z.verzija, objekt: novi, velicina: z.paket.length, izmijenjen: new Date() })
        .where(and(eq(sef.id, id), eq(sef.verzija, s.verzija)))
        .returning({ id: sef.id });
      if (promijenjeno.length === 0) return false;
      await tx.insert(dnevnikPristupa).values({
        organizacijaId,
        korisnikId: ja,
        radnja: 'izmjena_sefa',
        sefId: id,
        verzija: z.verzija,
      });
      return true;
    });
    if (!uspjelo) {
      await obrisiTiho(novi);
      throw new Odbijeno(409);
    }
    await obrisiTiho(s.objekt); // 3. tek sad stari objekt
    return { verzija: z.verzija };
  });

  app.put('/sefovi/:id/naziv', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { nazivSifrat } = NoviNaziv.parse(req.body);
    const ja = tkoJe(req);
    const { uloga, organizacijaId } = await sefZaClana(db, id, ja);
    if (uloga !== 'administrator') throw new Odbijeno(403);
    await db.transaction(async (tx) => {
      await tx.update(sef).set({ nazivSifrat }).where(eq(sef.id, id));
      // u dnevnik ide DA je preimenovan, ne novi naziv (šifriran je)
      await tx
        .insert(dnevnikPristupa)
        .values({ organizacijaId, korisnikId: ja, radnja: 'preimenovanje_sefa', sefId: id });
    });
    return { ok: true };
  });

  app.delete('/sefovi/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    const ja = tkoJe(req);
    const { sef: s, uloga, organizacijaId } = await sefZaClana(db, id, ja);
    if (uloga !== 'administrator') throw new Odbijeno(403);
    await db.transaction(async (tx) => {
      await tx.delete(sef).where(eq(sef.id, id)); // članstva se brišu kaskadno
      await tx
        .insert(dnevnikPristupa)
        .values({ organizacijaId, korisnikId: ja, radnja: 'brisanje_sefa', sefId: id });
    });
    await obrisiTiho(s.objekt);
    return { ok: true };
  });
};
