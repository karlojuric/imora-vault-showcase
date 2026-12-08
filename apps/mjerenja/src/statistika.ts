// Sažetak ponovljenih mjerenja. Medijan, a ne prosjek: jedan spori zahtjev (mreža, GC) ne smije pomaknuti
// rezultat. p95 pokazuje "loš, ali ne najgori" slučaj koji korisnik ipak osjeti.
export type Sazetak = { n: number; min: number; medijan: number; p95: number; max: number };

/** Percentil metodom najbližeg ranga (bez interpolacije): uvijek je jedno od izmjerenih vremena. */
export const percentil = (sortirano: number[], p: number): number => {
  if (sortirano.length === 0) throw new Error('Nema mjerenja');
  const rang = Math.ceil((p / 100) * sortirano.length);
  return sortirano[Math.min(Math.max(rang, 1), sortirano.length) - 1] as number;
};

export const sazmi = (vremena: number[]): Sazetak => {
  const s = [...vremena].sort((a, b) => a - b);
  return {
    n: s.length,
    min: s[0] as number,
    medijan: percentil(s, 50),
    p95: percentil(s, 95),
    max: s.at(-1) as number,
  };
};

/** Izmjeri asinkronu radnju n puta; prvih `zagrijavanje` poziva se baca (JIT, DNS, TLS veza). */
export const mjeri = async (
  n: number,
  radnja: (i: number) => Promise<unknown> | unknown,
  zagrijavanje = 1,
): Promise<Sazetak> => {
  for (let i = 0; i < zagrijavanje; i++) await radnja(-1 - i);
  const vremena: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    await radnja(i);
    vremena.push(performance.now() - t0);
  }
  return sazmi(vremena);
};

export const ms = (x: number) => `${x < 10 ? x.toFixed(1) : Math.round(x)} ms`;
