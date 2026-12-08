// Integracija sa Supabaseom: tajne Edge funkcija iz Vaulta (izvor istine) u projekt na Supabaseu.
//
// Supabase vrijednosti tajni ne vraća, nego samo njihov SHA-256 (Management API, GET …/secrets).
// To je dovoljno za usporedbu BEZ otkrivanja: računamo SHA-256 vrijednosti iz Vaulta lokalno i uspoređujemo,
// pa ni korisnik ni ispis ne vide nijednu vrijednost, a znamo je li na Supabaseu ista.
// Vrijednosti odlaze samo na Supabase, preko HTTPS-a, u tijelu zahtjeva (ne u argumentima, ne na disk).
import { createHash } from 'node:crypto';

const API = 'https://api.supabase.com/v1';

/** SUPABASE_* postavlja Supabase sam (URL, ključevi, baza) i ne dopušta ih mijenjati. */
export const AUTOMATSKA = /^SUPABASE_/;
/** Osobni pristupni token za Management API; u sefu stoji uz tajne, ali ne šalje se funkcijama. */
export const TOKEN_VARIJABLA = 'SUPABASE_ACCESS_TOKEN';

export const sha256 = (v: string) => createHash('sha256').update(v, 'utf8').digest('hex');

export class SupabaseProjekt {
  constructor(
    private readonly token: string,
    private readonly ref: string,
    private readonly f: typeof fetch = fetch,
  ) {
    if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error(`Neispravan ref projekta: ${ref}`);
  }

  private async zahtjev(metoda: 'GET' | 'POST', tijelo?: unknown) {
    const odg = await this.f(`${API}/projects/${this.ref}/secrets`, {
      method: metoda,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(tijelo ? { 'content-type': 'application/json' } : {}),
      },
      body: tijelo ? JSON.stringify(tijelo) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    if (odg.status === 401)
      throw new Error(`Supabase je odbio ${TOKEN_VARIJABLA} (istekao ili kriv)`);
    if (!odg.ok) throw new Error(`Supabase: greška ${odg.status}`);
    return odg;
  }

  /** naziv → SHA-256 vrijednosti, bez SUPABASE_* */
  async hashevi(): Promise<Map<string, string>> {
    const popis = (await (await this.zahtjev('GET')).json()) as { name: string; value: string }[];
    return new Map(popis.filter((t) => !AUTOMATSKA.test(t.name)).map((t) => [t.name, t.value]));
  }

  /** Postavlja (dodaje ili mijenja) navedene tajne; ostale ne dira. */
  async postavi(parovi: { name: string; value: string }[]) {
    await this.zahtjev('POST', parovi);
  }
}

export type Usporedba = {
  iste: string[];
  razlicite: string[];
  samoUVaultu: string[];
  samoNaSupabaseu: string[];
};

/** Usporedba po hashu: vrijednosti se ne ispisuju i ne šalju nikamo. */
export const usporedi = (vault: Map<string, string>, supabase: Map<string, string>): Usporedba => {
  const r: Usporedba = { iste: [], razlicite: [], samoUVaultu: [], samoNaSupabaseu: [] };
  for (const [naziv, vrijednost] of vault) {
    const h = supabase.get(naziv);
    if (h === undefined) r.samoUVaultu.push(naziv);
    else if (h === sha256(vrijednost)) r.iste.push(naziv);
    else r.razlicite.push(naziv);
  }
  for (const naziv of supabase.keys()) if (!vault.has(naziv)) r.samoNaSupabaseu.push(naziv);
  for (const popis of Object.values(r)) popis.sort();
  return r;
};

/**
 * Za svaku tajnu na Supabaseu: koje tajne iz sefova imaju ISTU vrijednost (po hashu).
 * Tako se otkrije da je npr. GEMINI_API_KEY funkcija isti ključ kao onaj u sefu Obrada, bez gledanja ijednog.
 */
export const nadjiIste = (
  izvori: { sef: string; naziv: string; vrijednost: string }[],
  supabase: Map<string, string>,
) => {
  const poHashu = new Map<string, string[]>();
  for (const i of izvori) {
    const h = sha256(i.vrijednost);
    poHashu.set(h, [...(poHashu.get(h) ?? []), `${i.sef}/${i.naziv}`]);
  }
  return [...supabase].map(([naziv, h]) => ({ naziv, isto: poHashu.get(h) ?? [] }));
};
