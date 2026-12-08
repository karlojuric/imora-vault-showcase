// Servisni tokeni (ADR-0009, FZ08 za strojeve): radnik, CI ili produkcijski poslužitelj čita JEDAN sef bez osobe.
//
// Administrator sefa napravi token u svom klijentu: par ključeva i tajna nastaju ondje, ključ sefa zaključa za
// javni ključ tokena (crypto_box, kao za novog člana), a poslužitelju pošalje samo javni ključ, hash tajne i
// zaključani ključ. Poslužitelj tako zna PROVJERITI token, ali ne može ni pročitati sef ni napraviti token sam.
import { timingSafeEqual } from 'node:crypto';
import { hashTajneTokena } from '@imora/crypto';
import { IdParam, NoviToken, TokenParam, uBase64, ZAGLAVLJE_TOKENA } from '@imora/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Ovisnosti } from '../aplikacija';
import { dnevnikPristupa, korisnik, projekt, sef, servisniToken } from '../baza/shema';
import { Odbijeno, sefZaAdministratora } from '../ovlasti';
import { tkoJe, trebaPrijava } from '../prijava';

const DAN_MS = 86_400_000;

/** Upravljanje tokenima: samo administrator sefa, kao i dodavanje članova. */
export const ruteTokena = async (app: FastifyInstance, { db }: Ovisnosti) => {
  app.addHook('preHandler', trebaPrijava);

  app.post('/sefovi/:id/tokeni', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const z = NoviToken.parse(req.body);
    const ja = tkoJe(req);
    const { sef: s, organizacijaId } = await sefZaAdministratora(db, id, ja);
    // ključ zaključan za staru generaciju (prije opoziva) token ne bi otvorio novu verziju sefa
    if (z.generacija !== s.generacijaKljuca) throw new Odbijeno(409);
    const istjece = new Date(Date.now() + z.dana * DAN_MS);
    await db.transaction(async (tx) => {
      await tx.insert(servisniToken).values({
        id: z.id,
        sefId: id,
        naziv: z.naziv,
        javniKljuc: z.javniKljuc,
        hashTajne: z.hashTajne,
        zakljucaniKljuc: z.zakljucaniKljuc,
        generacijaKljuca: z.generacija,
        dodao: ja,
        istjece,
      });
      await tx.insert(dnevnikPristupa).values({
        organizacijaId,
        korisnikId: ja,
        radnja: 'izrada_tokena',
        sefId: id,
        tokenId: z.id,
      });
    });
    return reply.code(201).send({ id: z.id, istjece: istjece.toISOString() });
  });

  app.get('/sefovi/:id/tokeni', async (req) => {
    const { id } = IdParam.parse(req.params);
    await sefZaAdministratora(db, id, tkoJe(req));
    const redovi = await db
      .select({ t: servisniToken, email: korisnik.email })
      .from(servisniToken)
      .innerJoin(korisnik, eq(korisnik.id, servisniToken.dodao))
      .where(eq(servisniToken.sefId, id))
      .orderBy(desc(servisniToken.napravljen));
    return redovi.map(({ t, email }) => ({
      id: t.id,
      naziv: t.naziv,
      napravio: email,
      napravljen: t.napravljen.toISOString(),
      istjece: t.istjece.toISOString(),
      zadnjaUpotreba: t.zadnjaUpotreba?.toISOString() ?? null,
    }));
  });

  /**
   * Opoziv tokena: poslužitelj mu odmah prestaje davati sef. Ključ sefa koji token zna ostaje valjan dok
   * administrator ne provede opoziv (novi ključ sefa); ako je token procurio, treba i to (ADR-0009).
   */
  app.delete('/sefovi/:id/tokeni/:tokenId', async (req) => {
    const { id, tokenId } = TokenParam.parse(req.params);
    const ja = tkoJe(req);
    const { organizacijaId } = await sefZaAdministratora(db, id, ja);
    await db.transaction(async (tx) => {
      const obrisani = await tx
        .delete(servisniToken)
        .where(and(eq(servisniToken.id, tokenId), eq(servisniToken.sefId, id)))
        .returning({ id: servisniToken.id });
      if (obrisani.length === 0) throw new Odbijeno(404);
      await tx.insert(dnevnikPristupa).values({
        organizacijaId,
        korisnikId: ja,
        radnja: 'opoziv_tokena',
        sefId: id,
        tokenId,
      });
    });
    return { obrisan: tokenId };
  });
};

/** Zaglavlje x-imora-token: <id>.<tajna u base64url>. Sve greške su ista 401, da se ne može pogađati što ne valja. */
const procitajZaglavlje = (req: FastifyRequest) => {
  const v = req.headers[ZAGLAVLJE_TOKENA];
  const [id, tajna] = typeof v === 'string' ? v.split('.') : [];
  if (!id || !tajna || !/^[0-9a-f-]{36}$/.test(id)) return undefined;
  const bajtovi = Buffer.from(tajna, 'base64url');
  return bajtovi.length === 32 ? { id, tajna: new Uint8Array(bajtovi) } : undefined;
};

/** Čitanje sefa tokenom: bez JWT-a, pa u zasebnoj skupini ruta, s vlastitim ograničenjem učestalosti. */
export const ruteCitanjaTokenom = async (app: FastifyInstance, { db, pohrana }: Ovisnosti) => {
  // stroj čita pri pokretanju; 60 u minuti pokriva i CI s više poslova, a pogađanje tajne (256 bita) ionako ne uspijeva
  const ogranicenje = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  app.get('/token/sef', ogranicenje, async (req) => {
    const z = procitajZaglavlje(req);
    if (!z) throw new Odbijeno(401, 'Token ne vrijedi');
    const [r] = await db
      .select({ t: servisniToken, s: sef, organizacijaId: projekt.organizacijaId })
      .from(servisniToken)
      .innerJoin(sef, eq(sef.id, servisniToken.sefId))
      .innerJoin(projekt, eq(projekt.id, sef.projektId))
      .where(eq(servisniToken.id, z.id));
    // usporedba u stalnom vremenu: trajanje odgovora ne otkriva koliko se bajtova hasha poklopilo
    const ispravan =
      r !== undefined &&
      timingSafeEqual(Buffer.from(hashTajneTokena(z.tajna)), Buffer.from(r.t.hashTajne)) &&
      r.t.istjece.getTime() > Date.now() &&
      r.t.generacijaKljuca === r.s.generacijaKljuca;
    if (!r || !ispravan) throw new Odbijeno(401, 'Token ne vrijedi');

    const paket = await pohrana.dohvati(r.s.objekt);
    await db.transaction(async (tx) => {
      await tx
        .update(servisniToken)
        .set({ zadnjaUpotreba: new Date() })
        .where(eq(servisniToken.id, r.t.id));
      // u dnevniku stoji administrator koji je napravio token i sam token: vidi se koji stroj je čitao
      await tx.insert(dnevnikPristupa).values({
        organizacijaId: r.organizacijaId,
        korisnikId: r.t.dodao,
        radnja: 'citanje_tokenom',
        sefId: r.s.id,
        verzija: r.s.verzija,
        tokenId: r.t.id,
      });
    });
    return {
      sefId: r.s.id,
      verzija: r.s.verzija,
      paket: uBase64(paket),
      zakljucaniKljuc: uBase64(r.t.zakljucaniKljuc),
    };
  });
};
