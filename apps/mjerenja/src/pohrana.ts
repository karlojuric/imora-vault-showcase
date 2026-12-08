// Brzina pohrane: spremanje, dohvat i brisanje objekta tipične veličine sefa, na S3 pohrani iz okružja
// (QStorage, Cloudflare R2, lokalni RustFS ili AWS S3, ista izvedba S3Pohrana kao na poslužitelju). Pokreće se kroz
// `imora-vault run`, pa ključevi pohrane ne leže na disku.
import { randomBytes } from 'node:crypto';
import { postavkeIzOkruzja, S3Pohrana } from '@imora/storage';
import { mjeri, type Sazetak } from './statistika';

/**
 * Naziv poslužitelja za rezultate. Kod Cloudflare R2 prvi dio naziva je ID računa
 * (<račun>.r2.cloudflarestorage.com): nije tajna, ali identificira račun, pa ne ide u rad.
 */
export const opisPosluzitelja = (endpoint: string) =>
  new URL(endpoint).host.replace(
    /^[0-9a-f]{32}(?=\.(?:[a-z]+\.)?r2\.cloudflarestorage\.com$)/i,
    '<račun>',
  );

export type RedPohrane = { velicina: number; spremi: Sazetak; dohvati: Sazetak; obrisi: Sazetak };

/** Veličine paketa: prazan sef, ~50 tajni, ~1000 tajni (vidi velicina.ts), i 1 MiB za usporedbu. */
export const VELICINE = [1065, 9257, 102441, 1048617];

export const mjeriPohranu = async (n = 20, velicine = VELICINE) => {
  const postavke = postavkeIzOkruzja();
  const pohrana = new S3Pohrana(postavke);
  const rezultati: RedPohrane[] = [];
  for (const velicina of velicine) {
    // svako ponavljanje dobiva svoj objekt s nasumičnim sadržajem, kao nova verzija sefa
    const imena = Array.from(
      { length: n + 1 },
      () => `mjerenje/${randomBytes(16).toString('hex')}.bin`,
    );
    const bajtovi = new Uint8Array(randomBytes(velicina));
    const ime = (i: number) => imena[i < 0 ? n : i] as string;
    const spremi = await mjeri(n, (i) => pohrana.spremi(ime(i), bajtovi));
    const dohvati = await mjeri(n, async (i) => {
      const b = await pohrana.dohvati(ime(i));
      if (b.length !== velicina) throw new Error('Dohvaćena je kriva veličina');
    });
    const obrisi = await mjeri(n, (i) => pohrana.obrisi(ime(i)));
    rezultati.push({ velicina, spremi, dohvati, obrisi });
  }
  // samo naziv poslužitelja: bucket i ključevi ne idu u rezultate
  return { posluzitelj: opisPosluzitelja(postavke.endpoint), n, rezultati };
};
