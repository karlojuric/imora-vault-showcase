// Web Worker: sva kriptografija i svi ključevi žive ovdje, odvojeno od koda koji crta stranicu (ADR-0008).
// Stranica šalje poruku "pozovi metodu X s argumentima", a natrag dobije samo rezultat (nazive, tajne koje korisnik gleda), nikad ključeve.
import {
  type FiltarDnevnika,
  GreskaApi,
  Imora,
  NijeProvjeren,
  type Osoba,
  procitajSecretKey,
  Sukob,
  type UlogaSefa,
  zapisiSecretKey,
} from '@imora/klijent';
import { procitajKljucUredaja, spremiKljucUredaja, WebPoznatiKljucevi } from './kljuc-uredaja';

const imora: Imora = new Imora({
  adresa: '/api',
  poznatiKljucevi: new WebPoznatiKljucevi(() => imora.email),
});

/** Zadnje dohvaćene osobe: stranica potvrđuje samo userId, a ključ koji se pamti uzima se odavde, ne od stranice. */
const prikazane = new Map<string, Osoba>();
const zapamti = (o: Osoba) => {
  prikazane.set(o.userId, o);
  return o;
};

const metode = {
  /** Registracija; Secret Key se sprema na uređaj i jednom vraća kao tekst za komplet za hitne slučajeve. */
  async registriraj(email: string, lozinka: string) {
    const kljuc = await imora.registriraj(email, lozinka);
    await spremiKljucUredaja(email, kljuc);
    return zapisiSecretKey(kljuc);
  },

  async imaKljucUredaja(email: string) {
    return (await procitajKljucUredaja(email)) !== undefined;
  },

  /** Prijava sa Secret Keyem s uređaja ili, na novom uređaju, s ručno unesenim (koji se tada zapamti). */
  async prijavi(email: string, lozinka: string, unesenSecretKey?: string) {
    const kljuc = unesenSecretKey
      ? procitajSecretKey(unesenSecretKey)
      : await procitajKljucUredaja(email);
    if (!kljuc)
      throw new Error('Na ovom uređaju nema Secret Keya. Unesi ga iz kompleta za hitne slučajeve.');
    await imora.prijavi(email, lozinka, kljuc);
    if (unesenSecretKey) await spremiKljucUredaja(email, kljuc);
    return imora.email ?? email;
  },

  async odjavi() {
    imora.odjavi(); // briše privatni ključ i ključeve sefova iz memorije
    prikazane.clear();
  },

  /** Secret Key s ovog uređaja, za ponovni prikaz kompleta za hitne slučajeve (samo prijavljenom korisniku). */
  async mojSecretKey() {
    const email = imora.email;
    const kljuc = email ? await procitajKljucUredaja(email) : undefined;
    if (!kljuc) throw new Error('Na ovom uređaju nema Secret Keya.');
    return zapisiSecretKey(kljuc);
  },

  osoba: async (upit: { email: string } | { userId: string }) => zapamti(await imora.osoba(upit)),
  /** Korisnik je usporedio sigurnosni broj osobe koju mu je radnik upravo prikazao. */
  async potvrdiOsobu(userId: string) {
    const o = prikazane.get(userId);
    if (!o) throw new Error('Osoba nije prikazana: ponovno otvori provjeru');
    await imora.potvrdiOsobu(o);
  },
  clanoviOrganizacije: (organizacijaId: string) => imora.clanoviOrganizacije(organizacijaId),
  ukloniIzOrganizacije: (organizacijaId: string, userId: string) =>
    imora.ukloniIzOrganizacije(organizacijaId, userId),
  clanoviSefa: (sefId: string) => imora.clanoviSefa(sefId),
  dodajUSef: (sefId: string, userId: string, uloga: UlogaSefa) =>
    imora.dodajUSef(sefId, userId, uloga),
  promijeniUlogu: (sefId: string, userId: string, uloga: UlogaSefa) =>
    imora.promijeniUlogu(sefId, userId, uloga),
  opozovi: (sefId: string, uklonjeni: string[]) => imora.opozovi(sefId, uklonjeni),
  dnevnikOrganizacije: (organizacijaId: string, f: FiltarDnevnika) =>
    imora.dnevnikOrganizacije(organizacijaId, f),
  dnevnikSefa: (sefId: string, f: FiltarDnevnika) => imora.dnevnikSefa(sefId, f),

  organizacije: () => imora.organizacije(),
  novaOrganizacija: (naziv: string) => imora.novaOrganizacija(naziv),
  dodajClanaOrganizacije: (organizacijaId: string, email: string) =>
    imora.dodajClanaOrganizacije(organizacijaId, email),
  projekti: (organizacijaId: string) => imora.projekti(organizacijaId),
  noviProjekt: (organizacijaId: string, naziv: string) => imora.noviProjekt(organizacijaId, naziv),
  sefovi: (projektId: string) => imora.sefovi(projektId),
  noviSef: (projektId: string, naziv: string) => imora.noviSef(projektId, naziv),
  otvoriSef: (sefId: string) => imora.otvoriSef(sefId),
  spremiSef: (...a: Parameters<Imora['spremiSef']>) => imora.spremiSef(...a),
  preimenujSef: (sefId: string, naziv: string) => imora.preimenujSef(sefId, naziv),
  obrisiSef: (sefId: string) => imora.obrisiSef(sefId),
};

export type Metode = typeof metode;
export type Poruka = { id: number; metoda: keyof Metode; argumenti: unknown[] };
export type Odgovor =
  | { id: number; rezultat: unknown }
  | {
      id: number;
      greska: { poruka: string; status?: number; sukob: boolean; osoba?: Osoba };
    };

self.onmessage = async (e: MessageEvent<Poruka>) => {
  const { id, metoda, argumenti } = e.data;
  try {
    const fn = metode[metoda] as (...a: unknown[]) => Promise<unknown>;
    self.postMessage({ id, rezultat: await fn(...argumenti) } satisfies Odgovor);
  } catch (g) {
    const greska = {
      poruka: g instanceof Error ? g.message : 'Nepoznata greška',
      status: g instanceof GreskaApi ? g.status : undefined,
      sukob: g instanceof Sukob,
      // ključ treba provjeriti: stranica prikaže sigurnosni broj te osobe
      osoba: g instanceof NijeProvjeren ? zapamti(g.osoba) : undefined,
    };
    self.postMessage({ id, greska } satisfies Odgovor);
  }
};
