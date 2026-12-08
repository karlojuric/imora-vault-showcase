// Rute za registraciju i prijavu preko authKeya (docs/dizajn/04-api-rute.md, prijetnje S1, I2, I7, D3).
import { hashAuthKey, laznaSol, provjeriAuthKey } from '@imora/crypto';
import { PrijavaZahtjev, RegistracijaZahtjev, SolZahtjev, uBase64 } from '@imora/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Ovisnosti } from '../aplikacija';
import { dnevnikPristupa, korisnik } from '../baza/shema';

// za nepostojeći e-mail usporedba ide s ovim hashom, da odgovor traje jednako dugo
const PRAZNI_HASH = new Uint8Array(32);

export const ruteAuth = async (app: FastifyInstance, o: Ovisnosti) => {
  const ogranicenje = { config: { rateLimit: { max: o.prijavaMax, timeWindow: '1 minute' } } };

  const nadjiKorisnika = async (email: string) =>
    (await o.db.select().from(korisnik).where(eq(korisnik.email, email)).limit(1))[0];

  app.post('/auth/sol', ogranicenje, async (req) => {
    const { email } = SolZahtjev.parse(req.body);
    const k = await nadjiKorisnika(email);
    // I7: nepostojeći e-mail dobije lažnu, ali uvijek istu sol
    return { sol: uBase64(k ? k.sol : laznaSol(email, o.tajnaSoli)) };
  });

  app.post('/auth/registracija', ogranicenje, async (req, reply) => {
    const z = RegistracijaZahtjev.parse(req.body);
    const upisano = await o.db
      .insert(korisnik)
      .values({
        id: z.userId,
        email: z.email,
        sol: z.sol,
        authHash: hashAuthKey(z.authKey), // authKey se ne sprema
        javniKljuc: z.javniKljuc,
        zakljucaniPrivatni: z.zakljucaniPrivatni,
      })
      .onConflictDoNothing()
      .returning({ id: korisnik.id });
    if (upisano.length === 0) return reply.code(409).send({ greska: 'Račun već postoji' });
    return reply.code(201).send({ ok: true });
  });

  app.post('/auth/prijava', ogranicenje, async (req, reply) => {
    const { email, authKey, trajanjeSati } = PrijavaZahtjev.parse(req.body);
    const k = await nadjiKorisnika(email);
    const ispravan = provjeriAuthKey(authKey, k?.authHash ?? PRAZNI_HASH);
    if (!k || !ispravan) return reply.code(401).send({ greska: 'Pogrešan e-mail ili ključ' });

    await o.db.insert(dnevnikPristupa).values({ korisnikId: k.id, radnja: 'prijava' });
    return {
      token: app.jwt.sign(
        { sub: Buffer.from(k.id).toString('hex') },
        { expiresIn: `${trajanjeSati}h` },
      ),
      userId: uBase64(k.id),
      javniKljuc: uBase64(k.javniKljuc),
      zakljucaniPrivatni: uBase64(k.zakljucaniPrivatni),
    };
  });
};
