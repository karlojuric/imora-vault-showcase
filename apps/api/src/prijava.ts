// Zaštita ruta tokenom: svaka prijavljena ruta zna tko je korisnik, a bez valjanog tokena dobije 401.
import type { FastifyReply, FastifyRequest } from 'fastify';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string }; // userId kao heksadecimalni zapis
    user: { sub: string };
  }
}

/** preHandler: provjerava potpis i rok tokena iz zaglavlja Authorization: Bearer. */
export const trebaPrijava = async (req: FastifyRequest, reply: FastifyReply) => {
  try {
    await req.jwtVerify();
  } catch {
    return reply.code(401).send({ greska: 'Potrebna prijava' });
  }
};

/** userId prijavljenog korisnika kao bajtovi (u bazi je bytea). */
export const tkoJe = (req: FastifyRequest): Uint8Array =>
  new Uint8Array(Buffer.from(req.user.sub, 'hex'));
