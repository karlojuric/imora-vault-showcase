// Sastavlja Fastify aplikaciju; ovisnosti dolaze izvana, pa testovi mogu dati svoju bazu i postavke.
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { Pohrana } from '@imora/storage';
import Fastify from 'fastify';
import { ZodError } from 'zod';
import type { Baza } from './baza/veza';
import { Odbijeno } from './ovlasti';
import { ruteAuth } from './rute/auth';
import { ruteClanstva } from './rute/clanstvo';
import { ruteDnevnika } from './rute/dnevnik';
import { ruteOrganizacija } from './rute/organizacije';
import { ruteSefova } from './rute/sefovi';
import { ruteCitanjaTokenom, ruteTokena } from './rute/tokeni';

export type Ovisnosti = {
  db: Baza;
  pohrana: Pohrana; // QStorage, lokalni RustFS ili memorija u testovima (ADR-0005)
  jwtTajna: string;
  tajnaSoli: Uint8Array;
  prijavaMax: number; // najviše zahtjeva za prijavu po minuti s jedne adrese (D3)
  logiranje?: boolean;
  /** jedan proxy ispred (Caddy): vjeruj samo njegovom X-Forwarded-For, inače bi svi dijelili jedno ograničenje */
  izaProxyja?: boolean;
};

export const napraviAplikaciju = async (o: Ovisnosti) => {
  // Fastify ne logira tijela zahtjeva; logira se samo ruta, status i trajanje (dokument 4)
  const app = Fastify({
    // u zapisu samo metoda i ruta: bez IP adrese i zaglavlja (ADR-0006, minimalni metapodaci)
    logger: o.logiranje
      ? { serializers: { req: (r) => ({ method: r.method, url: r.url }) } }
      : false,
    // vjeruje se samo neposrednom susjedu (skok 0 = Caddy); adresa koju klijent sam upiše u
    // X-Forwarded-For ispred toga se ignorira, pa se ograničenje prijava ne može zaobići
    ...(o.izaProxyja && { trustProxy: (_adresa: string, skok: number) => skok === 0 }),
    bodyLimit: 2 * 1024 * 1024, // paket do 1 MiB, u base64 oko 1,4 MiB
  });

  await app.register(jwt, { secret: o.jwtTajna });
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((greska, _req, reply) => {
    if (greska instanceof ZodError) return reply.code(400).send({ greska: 'Neispravan zahtjev' });
    if (greska instanceof Odbijeno)
      return reply.code(greska.status).send({ greska: greska.message });
    const status = (greska as { statusCode?: number }).statusCode;
    if (status === 429) return reply.code(429).send({ greska: 'Previše pokušaja' });
    if (status && status < 500) return reply.code(status).send({ greska: 'Neispravan zahtjev' });
    app.log.error(greska);
    return reply.code(500).send({ greska: 'Greška poslužitelja' });
  });

  await app.register(async (a) => ruteAuth(a, o));
  // svaka skupina ima svoj preHandler za token, pa ne utječe na rute prijave
  await app.register(async (a) => ruteOrganizacija(a, o));
  await app.register(async (a) => ruteSefova(a, o));
  await app.register(async (a) => ruteClanstva(a, o));
  await app.register(async (a) => ruteDnevnika(a, o));
  await app.register(async (a) => ruteTokena(a, o));
  // čitanje tokenom nema JWT: zasebna skupina bez preHandlera trebaPrijava
  await app.register(async (a) => ruteCitanjaTokenom(a, o));
  return app;
};
