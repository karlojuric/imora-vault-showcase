// Strana stranice: `imora.otvoriSef(id)` izgleda kao običan poziv, a zapravo šalje poruku radniku i čeka odgovor.
import type { Osoba } from '@imora/klijent';
import type { Metode, Odgovor, Poruka } from './radnik';

export class GreskaRadnika extends Error {
  constructor(
    poruka: string,
    readonly status?: number,
    readonly sukob = false,
    readonly osoba?: Osoba,
  ) {
    super(poruka);
  }
}

const radnik = new Worker(new URL('./radnik.ts', import.meta.url), { type: 'module' });
const cekaju = new Map<number, { ok: (v: unknown) => void; ne: (g: GreskaRadnika) => void }>();
let sljedeci = 0;

radnik.onmessage = (e: MessageEvent<Odgovor>) => {
  const c = cekaju.get(e.data.id);
  if (!c) return;
  cekaju.delete(e.data.id);
  if ('greska' in e.data)
    c.ne(
      new GreskaRadnika(
        e.data.greska.poruka,
        e.data.greska.status,
        e.data.greska.sukob,
        e.data.greska.osoba,
      ),
    );
  else c.ok(e.data.rezultat);
};

type Udaljeno = {
  [K in keyof Metode]: (...a: Parameters<Metode[K]>) => Promise<Awaited<ReturnType<Metode[K]>>>;
};

/** Sve metode radnika, s istim tipovima kao u radnik.ts. */
export const imora = new Proxy({} as Udaljeno, {
  get:
    (_, metoda) =>
    (...argumenti: unknown[]) =>
      new Promise((ok, ne) => {
        const id = sljedeci++;
        cekaju.set(id, { ok, ne });
        radnik.postMessage({ id, metoda: metoda as keyof Metode, argumenti } satisfies Poruka);
      }),
});
