// Isti testovi za svaku izvedbu pohrane: svaka mora jednako odgovarati na spremi, dohvati i obrisi.
import { describe, expect, it } from 'vitest';
import { NePostoji, type Pohrana } from '../src';

const ime = () => `test/${crypto.randomUUID()}.bin`;
const bajtovi = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export const testirajUgovor = (naziv: string, dajPohranu: () => Pohrana) => {
  describe(`ugovor pohrane: ${naziv}`, () => {
    it('vraća točno iste bajtove koje je spremila', async () => {
      const p = dajPohranu();
      const i = ime();
      const b = bajtovi(1065); // veličina paketa malog sefa
      await p.spremi(i, b);
      expect(await p.dohvati(i)).toEqual(b);
      await p.obrisi(i);
    });

    it('nepostojeći objekt baca NePostoji', async () => {
      await expect(dajPohranu().dohvati(ime())).rejects.toBeInstanceOf(NePostoji);
    });

    it('nakon brisanja objekt ne postoji, a ponovno brisanje nije greška', async () => {
      const p = dajPohranu();
      const i = ime();
      await p.spremi(i, bajtovi(32));
      await p.obrisi(i);
      await expect(p.dohvati(i)).rejects.toBeInstanceOf(NePostoji);
      await expect(p.obrisi(i)).resolves.toBeUndefined();
    });

    it('spremanje pod istim imenom prepisuje objekt', async () => {
      const p = dajPohranu();
      const i = ime();
      await p.spremi(i, bajtovi(16));
      const novo = bajtovi(16);
      await p.spremi(i, novo);
      expect(await p.dohvati(i)).toEqual(novo);
      await p.obrisi(i);
    });
  });
};
