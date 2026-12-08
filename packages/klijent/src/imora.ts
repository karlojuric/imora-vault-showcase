// Klijent Imore: sve što korisnik radi prolazi ovuda, a ključevi (masterKey, privatni ključ, ključevi sefova) ostaju u ovom objektu.
import {
  decryptVault,
  deriveKeys,
  encryptVault,
  generateSecretKey,
  generirajParKljuceva,
  generirajSol,
  init,
  jednakiBajtovi,
  noviKljucSefa,
  noviServisniToken,
  otisak,
  otkljucajKljucSefa,
  otkljucajNaziv,
  otkljucajPrivatni,
  provjeriPar,
  type SadrzajSefa,
  sigurnosniBroj,
  zakljucajKljucSefa,
  zakljucajNaziv,
  zakljucajPrivatni,
} from '@imora/crypto';
import {
  ClanOrganizacijeOdgovor,
  ClanSefaOdgovor,
  DnevnikUpis,
  izBase64,
  JavniKljucOdgovor,
  PrijavaOdgovor,
  type Radnja,
  SadrzajOdgovor,
  SefUPopisu,
  SolOdgovor,
  TOKEN,
  TokenUPopisu,
  uBase64,
} from '@imora/shared';
import sodium from 'libsodium-wrappers-sumo';
import { GreskaApi, NijeProvjeren, type Osoba, StarijaVerzija, Sukob } from './greske';
import { MemorijskiPoznatiKljucevi, type PoznatiKljucevi } from './poznati-kljucevi';
import { MemorijskeVerzije, type ZapamceneVerzije } from './verzije';

export type Postavke = {
  /** Adresa poslužitelja, npr. http://localhost:3000 ili /api u pregledniku. */
  adresa: string;
  /** Za testove ili okruženja bez globalnog fetcha. */
  fetch?: typeof fetch;
  /** Zapamćeni provjereni ključevi: web IndexedDB, CLI datoteka, testovi memorija (ADR-0002). */
  poznatiKljucevi?: PoznatiKljucevi;
  /** Najviše viđene verzije sefova: CLI datoteka, web i testovi memorija (ADR-0003, T2). */
  zapamceneVerzije?: ZapamceneVerzije;
};

export type UlogaSefa = 'administrator' | 'pisanje' | 'citanje';

export type Organizacija = { id: string; naziv: string; uloga: 'vlasnik' | 'clan' };
export type Projekt = { id: string; naziv: string };
export type Sef = {
  id: string;
  /** null kad ključ sefa još ne možemo otvoriti: zaključao ga je član čiji ključ nismo provjerili. */
  naziv: string | null;
  uloga: UlogaSefa;
  verzija: number;
  /** userId (hex) člana koji nam je zaključao ključ, kad ga treba provjeriti da bismo otvorili sef */
  posiljatelj?: string;
  /** netko od članova više nije u organizaciji: administrator treba provesti opoziv */
  cekaOpoziv: boolean;
};
export type ClanSefa = {
  userId: string;
  email: string;
  uloga: UlogaSefa;
  ja: boolean;
  uOrganizaciji: boolean;
};
export type ClanOrganizacije = { userId: string; email: string; uloga: 'vlasnik' | 'clan' };
export type OtvorenSef = { sadrzaj: SadrzajSefa; verzija: number };
export type FiltarDnevnika = {
  od?: string;
  do?: string;
  korisnik?: string;
  prije?: number;
  koliko?: number;
};
export type UpisDnevnika = {
  id: number;
  vrijeme: string;
  radnja: Radnja;
  tko: string;
  /** na koga se radnja odnosi (e-mail), npr. dodani ili opozvani član */
  cilj: string | null;
  /** naziv dopisuje klijent; null ako sef ne možemo otvoriti ili više ne postoji */
  sef: { id: string; naziv: string | null } | null;
  verzija: number | null;
  /** servisni token (čitanje, izrada, opoziv); naziv null ako je token obrisan */
  token: { id: string; naziv: string | null } | null;
};

export type TokenSefa = {
  id: string;
  naziv: string;
  napravio: string;
  napravljen: string;
  istjece: string;
  zadnjaUpotreba: string | null;
};

/**
 * Sesija spremljena izvan memorije (CLI: OS keychain), da `run` ne traži lozinku pri svakom pokretanju.
 * Sadrži otključani privatni ključ, pa vrijedi koliko i token (1 h) i čuva se samo u keychainu (ADR-0008).
 */
export type SpremljenaSesija = {
  token: string;
  email: string;
  userId: string;
  javni: string;
  privatni: string;
  /** do kada vrijedi token (ms od 1970.) */
  istjece: number;
};

/**
 * Rad bez mreže: što treba da se sef otvori kad Vault ne odgovara. SVE su šifrati ili javni podaci,
 * isto ono što ionako drži poslužitelj, pa smiju na disk. Otvaraju se tek lozinkom i Secret Keyem
 * (OfflineRacun) ili ključem iz sesije u keychainu (OfflineSef).
 */
export type OfflineRacun = {
  email: string;
  userId: string;
  sol: string;
  zakljucaniPrivatni: string;
  javni: string;
};
export type OfflineSef = {
  sefId: string;
  verzija: number;
  paket: string;
  zakljucaniKljuc: string;
  dodao: string;
  nazivSifrat: string;
  /** kada je kopija spremljena (ISO), da korisnik zna koliko je stara */
  spremljeno: string;
};

type Sesija = {
  token: string;
  email: string;
  userId: Uint8Array;
  javni: Uint8Array;
  privatni: Uint8Array;
};

const hex = (b: Uint8Array) => sodium.to_hex(b);

/** Istek iz JWT-a (polje exp). Token čitamo samo za vrijeme isteka; potpis provjerava poslužitelj. */
const istekTokena = (token: string): number => {
  const dio = token.split('.')[1] ?? '';
  const { exp } = JSON.parse(
    sodium.to_string(sodium.from_base64(dio, sodium.base64_variants.URLSAFE_NO_PADDING)),
  ) as {
    exp?: number;
  };
  return (exp ?? 0) * 1000;
};
const izHexa = (h: string) => sodium.from_hex(h);

export class Imora {
  private sesija: Sesija | undefined;
  /** Otključani ključevi sefova, samo u memoriji i samo dok traje sesija. */
  private readonly kljuceviSefova = new Map<string, Uint8Array>();
  /** Dešifrirani nazivi, za opoziv (novi naziv se šifrira novim ključem). */
  private readonly naziviSefova = new Map<string, string>();
  /** šifrati iz popisa sefova i zadnji pročitani paketi: od njih nastaje kopija za rad bez mreže */
  private readonly siroviSefovi = new Map<
    string,
    { zakljucaniKljuc: Uint8Array; dodao: Uint8Array; nazivSifrat: Uint8Array }
  >();
  private readonly zadnjiPaketi = new Map<string, { verzija: number; paket: Uint8Array }>();
  private zadnjiOfflineRacun: OfflineRacun | undefined;
  private readonly poznati: PoznatiKljucevi;
  private readonly verzije: ZapamceneVerzije;

  constructor(private readonly p: Postavke) {
    this.poznati = p.poznatiKljucevi ?? new MemorijskiPoznatiKljucevi();
    this.verzije = p.zapamceneVerzije ?? new MemorijskeVerzije();
  }

  get prijavljen() {
    return this.sesija !== undefined;
  }

  get email() {
    return this.sesija?.email;
  }

  // ---------- prijava ----------

  /**
   * Registracija: sve ključeve napravi klijent (Teorija pogl. 16, 24).
   * Vraća Secret Key, koji pozivatelj mora spremiti na uređaj i pokazati korisniku za komplet za hitne slučajeve.
   */
  async registriraj(email: string, lozinka: string): Promise<Uint8Array> {
    await init();
    const sol = generirajSol();
    const secretKey = generateSecretKey();
    const userId = sodium.randombytes_buf(16);
    const { authKey, masterKey } = deriveKeys(lozinka, sol, secretKey);
    const par = generirajParKljuceva();
    try {
      await this.posalji('POST', '/auth/registracija', {
        email,
        userId: uBase64(userId),
        sol: uBase64(sol),
        authKey: uBase64(authKey),
        javniKljuc: uBase64(par.publicKey),
        zakljucaniPrivatni: uBase64(zakljucajPrivatni(par.privateKey, masterKey, userId)),
      });
    } finally {
      sodium.memzero(masterKey);
      sodium.memzero(authKey);
      sodium.memzero(par.privateKey);
    }
    return secretKey;
  }

  /** Prijava: sol → deriveKeys → authKey poslužitelju → otključan privatni ključ uz provjeru para (S4). */
  async prijavi(
    email: string,
    lozinka: string,
    secretKey: Uint8Array,
    trajanjeSati?: number,
  ): Promise<void> {
    await init();
    const { sol } = SolOdgovor.parse(await this.posalji('POST', '/auth/sol', { email }));
    const { authKey, masterKey } = deriveKeys(lozinka, sol, secretKey);
    try {
      const odg = PrijavaOdgovor.parse(
        await this.posalji('POST', '/auth/prijava', {
          email,
          authKey: uBase64(authKey),
          trajanjeSati,
        }),
      );
      const privatni = otkljucajPrivatni(odg.zakljucaniPrivatni, masterKey, odg.userId);
      if (!provjeriPar(privatni, odg.javniKljuc))
        throw new Error('Poslužitelj je poslao par ključeva koji ne odgovara');
      this.sesija = {
        token: odg.token,
        email: email.toLowerCase(),
        userId: odg.userId,
        javni: odg.javniKljuc,
        privatni,
      };
      this.zadnjiOfflineRacun = {
        email: email.toLowerCase(),
        userId: uBase64(odg.userId),
        sol: uBase64(sol),
        zakljucaniPrivatni: uBase64(odg.zakljucaniPrivatni),
        javni: uBase64(odg.javniKljuc),
      };
    } finally {
      // masterKey je trebao samo za otključavanje privatnog ključa
      sodium.memzero(masterKey);
      sodium.memzero(authKey);
    }
  }

  /** Sesija za spremanje u keychain. Ključevi sefova se ne spremaju: otvaraju se ponovno iz popisa sefova. */
  izveziSesiju(): SpremljenaSesija {
    const s = this.trebaSesija();
    return {
      token: s.token,
      email: s.email,
      userId: uBase64(s.userId),
      javni: uBase64(s.javni),
      privatni: uBase64(s.privatni),
      istjece: istekTokena(s.token),
    };
  }

  /**
   * Nastavak spremljene sesije. Prije toga provjerava je li token istekao i odgovara li privatni ključ javnom,
   * da se oštećen ili podmetnut zapis u keychainu ne prihvati.
   */
  async obnoviSesiju(z: SpremljenaSesija): Promise<boolean> {
    await init();
    if (Date.now() >= z.istjece - 60_000) return false; // minuta rezerve da ne istekne usred naredbe
    const privatni = izBase64(z.privatni);
    const javni = izBase64(z.javni);
    if (!provjeriPar(privatni, javni)) return false;
    this.sesija = { token: z.token, email: z.email, userId: izBase64(z.userId), javni, privatni };
    return true;
  }

  // ---------- rad bez mreže ----------

  /** Podaci za prijavu bez mreže, poznati nakon prijave; CLI ih sprema u ~/.imora. */
  offlineRacun(): OfflineRacun | undefined {
    return this.zadnjiOfflineRacun;
  }

  /**
   * Prijava bez mreže: isto izvođenje ključeva kao prijavi (Argon2id, Secret Key), ali sol i zaključani
   * privatni ključ dolaze iz spremljene kopije. Kriva lozinka → privatni se ne otključa → greška.
   * Token nema, pa ovakva sesija služi samo za otvaranje spremljenih sefova.
   */
  async prijaviOffline(z: OfflineRacun, lozinka: string, secretKey: Uint8Array) {
    await init();
    const { authKey, masterKey } = deriveKeys(lozinka, izBase64(z.sol), secretKey);
    try {
      const userId = izBase64(z.userId);
      const javni = izBase64(z.javni);
      let privatni: Uint8Array;
      try {
        privatni = otkljucajPrivatni(izBase64(z.zakljucaniPrivatni), masterKey, userId);
      } catch {
        throw new GreskaApi(401, 'Kriva lozinka');
      }
      if (!provjeriPar(privatni, javni)) throw new Error('Spremljeni par ključeva ne odgovara');
      this.sesija = { token: '', email: z.email, userId, javni, privatni };
    } finally {
      sodium.memzero(masterKey);
      sodium.memzero(authKey);
    }
  }

  /** Kopija zadnje pročitane verzije sefa za rad bez mreže (samo šifrati). */
  zapisZaOffline(sefId: string): OfflineSef | undefined {
    const r = this.siroviSefovi.get(sefId);
    const p = this.zadnjiPaketi.get(sefId);
    if (!r || !p) return undefined;
    return {
      sefId,
      verzija: p.verzija,
      paket: uBase64(p.paket),
      zakljucaniKljuc: uBase64(r.zakljucaniKljuc),
      dodao: uBase64(r.dodao),
      nazivSifrat: uBase64(r.nazivSifrat),
      spremljeno: new Date().toISOString(),
    };
  }

  /**
   * Otvara spremljenu kopiju istim provjerama kao na mreži: ključ sefa samo od provjerenog pošiljatelja
   * (ADR-0002), sadržaj i naziv uz AD s ID-em sefa i verzijom (ADR-0003). Izmijenjena kopija se ne otvara.
   */
  async otvoriOffline(z: OfflineSef): Promise<OtvorenSef & { naziv: string }> {
    const s = this.trebaSesija();
    const dodao = izBase64(z.dodao);
    const javniPosiljatelja = jednakiBajtovi(dodao, s.userId)
      ? s.javni
      : await this.poznati.dohvati(hex(dodao));
    if (!javniPosiljatelja)
      throw new Error('Ključ sefa dao je član čiji ključ na ovom uređaju nije provjeren');
    const kljuc = otkljucajKljucSefa(izBase64(z.zakljucaniKljuc), javniPosiljatelja, s.privatni);
    try {
      const naziv = otkljucajNaziv(izBase64(z.nazivSifrat), kljuc, z.sefId);
      const sadrzaj = decryptVault(izBase64(z.paket), kljuc, {
        vaultId: z.sefId,
        verzija: z.verzija,
      });
      return { sadrzaj, verzija: z.verzija, naziv };
    } finally {
      sodium.memzero(kljuc);
    }
  }

  /** Odjava: briše ključeve iz memorije, ne samo token. */
  odjavi() {
    if (this.sesija) sodium.memzero(this.sesija.privatni);
    for (const k of this.kljuceviSefova.values()) sodium.memzero(k);
    this.kljuceviSefova.clear();
    this.naziviSefova.clear();
    this.siroviSefovi.clear();
    this.zadnjiPaketi.clear();
    this.sesija = undefined;
  }

  // ---------- organizacije i projekti ----------

  organizacije() {
    return this.posalji<Organizacija[]>('GET', '/organizacije');
  }

  novaOrganizacija(naziv: string) {
    return this.posalji<Organizacija>('POST', '/organizacije', { naziv });
  }

  async dodajClanaOrganizacije(organizacijaId: string, email: string) {
    await this.posalji('POST', `/organizacije/${organizacijaId}/clanovi`, { email });
  }

  async clanoviOrganizacije(organizacijaId: string): Promise<ClanOrganizacije[]> {
    const r = ClanOrganizacijeOdgovor.array().parse(
      await this.posalji('GET', `/organizacije/${organizacijaId}/clanovi`),
    );
    return r.map((c) => ({ ...c, userId: hex(c.userId) }));
  }

  /** Uklanja člana iz organizacije. Njegovi sefovi zatim čekaju opoziv (stari ključ sefa još zna). */
  async ukloniIzOrganizacije(organizacijaId: string, userId: string) {
    await this.posalji('DELETE', `/organizacije/${organizacijaId}/clanovi/${userId}`);
  }

  projekti(organizacijaId: string) {
    return this.posalji<Projekt[]>('GET', `/organizacije/${organizacijaId}/projekti`);
  }

  noviProjekt(organizacijaId: string, naziv: string) {
    return this.posalji<Projekt>('POST', `/organizacije/${organizacijaId}/projekti`, { naziv });
  }

  // ---------- sefovi ----------

  /**
   * Popis sefova: za svaki otključa ključ sefa i dešifrira naziv. Poslužitelj šalje samo šifrate.
   * Ključ koji nam je zaključao netko drugi otvaramo SAMO s njegovim zapamćenim provjerenim javnim ključem,
   * nikad s onim koji upravo pošalje poslužitelj (ADR-0002, napad S3: poslužitelj podmeće svoj sef).
   */
  async sefovi(projektId: string): Promise<Sef[]> {
    const s = this.trebaSesija();
    const popis = SefUPopisu.array().parse(
      await this.posalji('GET', `/projekti/${projektId}/sefovi`),
    );
    const rezultat: Sef[] = [];
    for (const x of popis) {
      const osnova = { id: x.id, uloga: x.uloga, verzija: x.verzija, cekaOpoziv: x.cekaOpoziv };
      const ja = jednakiBajtovi(x.dodao, s.userId);
      const javniPosiljatelja = ja ? s.javni : await this.poznati.dohvati(hex(x.dodao));
      try {
        if (!javniPosiljatelja) throw new Error('pošiljatelj nije provjeren');
        const kljuc = otkljucajKljucSefa(x.zakljucaniKljuc, javniPosiljatelja, s.privatni);
        const naziv = otkljucajNaziv(x.nazivSifrat, kljuc, x.id);
        this.siroviSefovi.set(x.id, {
          zakljucaniKljuc: x.zakljucaniKljuc,
          dodao: x.dodao,
          nazivSifrat: x.nazivSifrat,
        });
        this.kljuceviSefova.set(x.id, kljuc);
        this.naziviSefova.set(x.id, naziv);
        rezultat.push({ ...osnova, naziv });
      } catch {
        // nije provjeren ili se ključ ne otvara zapamćenim ključem: sef ostaje zaključan
        rezultat.push({ ...osnova, naziv: null, posiljatelj: hex(x.dodao) });
      }
    }
    return rezultat;
  }

  /** Novi sef: ID, ključ i šifrati nastaju ovdje; ključ sefa zaključamo sami sebi. */
  async noviSef(projektId: string, naziv: string): Promise<string> {
    const s = this.trebaSesija();
    const sefId = crypto.randomUUID(); // ulazi u AD, pa ga mora znati klijent (ADR-0003)
    const kljuc = noviKljucSefa();
    await this.posalji('POST', `/projekti/${projektId}/sefovi`, {
      sefId,
      nazivSifrat: uBase64(zakljucajNaziv(naziv, kljuc, sefId)),
      zakljucaniKljuc: uBase64(zakljucajKljucSefa(kljuc, s.javni, s.privatni)),
      paket: uBase64(encryptVault({ stavke: [] }, kljuc, { vaultId: sefId, verzija: 1 })),
    });
    this.kljuceviSefova.set(sefId, kljuc);
    this.naziviSefova.set(sefId, naziv);
    return sefId;
  }

  async otvoriSef(sefId: string): Promise<OtvorenSef> {
    const kljuc = this.kljucSefa(sefId);
    const { verzija, paket } = SadrzajOdgovor.parse(
      await this.posalji('GET', `/sefovi/${sefId}/sadrzaj`),
    );
    // Stari paket pod starim brojem AD ne otkriva (paket je stvarno postojao): otkriva ga samo zapamćeni broj (T2)
    const zapamcena = await this.verzije.dohvati(sefId);
    if (zapamcena !== undefined && verzija < zapamcena)
      throw new StarijaVerzija(sefId, verzija, zapamcena);
    // AD veže ID i verziju: poslužitelj ne može podmetnuti tuđi paket ni stari pod novim brojem (T2, T3)
    const sadrzaj = decryptVault(paket, kljuc, { vaultId: sefId, verzija });
    // broj se pamti tek NAKON uspješnog dešifriranja: lažno visok broj poslužitelja ne bi prošao AD,
    // pa ne može "zaključati" sef unaprijed
    if (zapamcena === undefined || verzija > zapamcena) await this.verzije.spremi(sefId, verzija);
    this.zadnjiPaketi.set(sefId, { verzija, paket });
    return { sadrzaj, verzija };
  }

  /** Sprema novu verziju (trenutna + 1). Ako je netko bio brži, baca Sukob i ništa ne prepisuje. */
  async spremiSef(sefId: string, sadrzaj: SadrzajSefa, trenutnaVerzija: number): Promise<number> {
    const verzija = trenutnaVerzija + 1;
    const paket = encryptVault(sadrzaj, this.kljucSefa(sefId), { vaultId: sefId, verzija });
    await this.posalji('PUT', `/sefovi/${sefId}/sadrzaj`, { verzija, paket: uBase64(paket) });
    await this.verzije.spremi(sefId, verzija); // vlastita izmjena: stariju od nje više ne prihvaćamo
    return verzija;
  }

  async preimenujSef(sefId: string, naziv: string) {
    const nazivSifrat = zakljucajNaziv(naziv, this.kljucSefa(sefId), sefId);
    await this.posalji('PUT', `/sefovi/${sefId}/naziv`, { nazivSifrat: uBase64(nazivSifrat) });
    this.naziviSefova.set(sefId, naziv);
  }

  async obrisiSef(sefId: string) {
    await this.posalji('DELETE', `/sefovi/${sefId}`);
    const k = this.kljuceviSefova.get(sefId);
    if (k) sodium.memzero(k);
    this.kljuceviSefova.delete(sefId);
  }

  // ---------- osobe i provjera ključeva (ADR-0002) ----------

  /** Javni ključ osobe s poslužitelja, sa sigurnosnim brojem i stanjem u odnosu na zapamćeni ključ. */
  async osoba(upit: { email: string } | { userId: string }): Promise<Osoba> {
    const s = this.trebaSesija();
    const q = 'email' in upit ? `email=${encodeURIComponent(upit.email)}` : `userId=${upit.userId}`;
    const o = JavniKljucOdgovor.parse(await this.posalji('GET', `/korisnici/javni-kljuc?${q}`));
    const userId = hex(o.userId);
    const zapamcen = await this.poznati.dohvati(userId);
    return {
      userId,
      email: o.email,
      javniKljuc: o.javniKljuc,
      // jedan broj iz oba otiska: obje strane vide isti, pa jedna usporedba provjerava oba smjera
      sigurnosniBroj: sigurnosniBroj(otisak(s.userId, s.javni), otisak(o.userId, o.javniKljuc)),
      stanje: !zapamcen
        ? 'novi'
        : jednakiBajtovi(zapamcen, o.javniKljuc)
          ? 'provjeren'
          : 'promijenjen',
    };
  }

  /** Korisnik je usporedio sigurnosni broj i potvrdio: ključ se pamti kao provjeren. */
  async potvrdiOsobu(osoba: Pick<Osoba, 'userId' | 'javniKljuc'>) {
    await this.poznati.spremi(osoba.userId, osoba.javniKljuc);
  }

  /** Provjereni javni ključ ili NijeProvjeren. Ako poslužitelj šalje drugi ključ od zapamćenog, ne nastavljamo. */
  private async provjerenKljuc(userId: string): Promise<Uint8Array> {
    const o = await this.osoba({ userId });
    if (o.stanje !== 'provjeren') throw new NijeProvjeren(o);
    return o.javniKljuc;
  }

  // ---------- članstvo u sefu i opoziv ----------

  async clanoviSefa(sefId: string): Promise<ClanSefa[]> {
    const s = this.trebaSesija();
    const r = ClanSefaOdgovor.array().parse(await this.posalji('GET', `/sefovi/${sefId}/clanovi`));
    return r.map((c) => ({
      userId: hex(c.userId),
      email: c.email,
      uloga: c.uloga,
      ja: jednakiBajtovi(c.userId, s.userId),
      uOrganizaciji: c.uOrganizaciji,
    }));
  }

  /** Dodaje osobu u sef: ključ sefa zaključamo njezinim PROVJERENIM javnim ključem i našim privatnim (crypto_box). */
  async dodajUSef(sefId: string, userId: string, uloga: UlogaSefa) {
    const s = this.trebaSesija();
    const javni = await this.provjerenKljuc(userId);
    const zakljucan = zakljucajKljucSefa(this.kljucSefa(sefId), javni, s.privatni);
    await this.posalji('POST', `/sefovi/${sefId}/clanovi`, {
      userId: uBase64(izHexa(userId)),
      uloga,
      zakljucaniKljuc: uBase64(zakljucan),
    });
  }

  async promijeniUlogu(sefId: string, userId: string, uloga: UlogaSefa) {
    await this.posalji('PATCH', `/sefovi/${sefId}/clanovi/${userId}`, { uloga });
  }

  /**
   * Opoziv: novi ključ sefa, sadržaj i naziv šifrirani njime (verzija n+1), novi zaključani ključ za svakog preostalog člana.
   * Uklonjeni stari ključ i dalje zna, ali nove šifrate više ne dobiva, a da ih i dobije, ne bi ih otvorio.
   */
  async opozovi(sefId: string, uklonjeni: string[]) {
    const s = this.trebaSesija();
    const naziv = this.naziviSefova.get(sefId);
    if (!naziv) throw new Error('Ključ sefa nije otključan: najprije učitaj popis sefova');
    const clanovi = ClanSefaOdgovor.array().parse(
      await this.posalji('GET', `/sefovi/${sefId}/clanovi`),
    );
    const moj = clanovi.find((c) => jednakiBajtovi(c.userId, s.userId));
    if (!moj) throw new GreskaApi(404, 'Nisi član sefa');
    const preostali = clanovi.filter((c) => !uklonjeni.includes(hex(c.userId)));

    // svi preostali moraju imati provjeren ključ, inače bismo novi ključ sefa mogli dati podmetnutom ključu
    const javni = new Map<string, Uint8Array>();
    for (const c of preostali) {
      const id = hex(c.userId);
      javni.set(id, jednakiBajtovi(c.userId, s.userId) ? s.javni : await this.provjerenKljuc(id));
    }

    const { sadrzaj, verzija } = await this.otvoriSef(sefId);
    const novi = noviKljucSefa();
    const novaVerzija = verzija + 1;
    await this.posalji('POST', `/sefovi/${sefId}/opoziv`, {
      uklonjeni: uklonjeni.map((u) => uBase64(izHexa(u))),
      generacija: moj.generacijaKljuca + 1,
      verzija: novaVerzija,
      paket: uBase64(encryptVault(sadrzaj, novi, { vaultId: sefId, verzija: novaVerzija })),
      nazivSifrat: uBase64(zakljucajNaziv(naziv, novi, sefId)),
      kljucevi: [...javni].map(([id, j]) => ({
        userId: uBase64(izHexa(id)),
        zakljucaniKljuc: uBase64(zakljucajKljucSefa(novi, j, s.privatni)),
      })),
    });
    const stari = this.kljuceviSefova.get(sefId);
    if (stari) sodium.memzero(stari);
    this.kljuceviSefova.set(sefId, novi);
    return novaVerzija;
  }

  // ---------- servisni tokeni (ADR-0009) ----------

  /**
   * Novi servisni token za sef (administrator). Ključ sefa zaključamo za javni ključ tokena NAŠIM privatnim
   * ključem, pa ga stroj otvara našim javnim ključem iz tokena. Vraća zapis tokena: prikaže se jednom.
   */
  async napraviToken(sefId: string, naziv: string, dana: number = TOKEN.zadanoDana) {
    const s = this.trebaSesija();
    const clanovi = ClanSefaOdgovor.array().parse(
      await this.posalji('GET', `/sefovi/${sefId}/clanovi`),
    );
    const moj = clanovi.find((c) => jednakiBajtovi(c.userId, s.userId));
    if (!moj) throw new GreskaApi(404, 'Nisi član sefa');
    const { zapis, token } = noviServisniToken(s.javni);
    try {
      const odg = (await this.posalji('POST', `/sefovi/${sefId}/tokeni`, {
        id: token.id,
        naziv,
        javniKljuc: uBase64(token.javni),
        hashTajne: uBase64(token.hashTajne),
        zakljucaniKljuc: uBase64(
          zakljucajKljucSefa(this.kljucSefa(sefId), token.javni, s.privatni),
        ),
        generacija: moj.generacijaKljuca,
        dana,
      })) as { istjece: string };
      return { id: token.id, zapis, istjece: odg.istjece };
    } finally {
      sodium.memzero(token.privatni);
      sodium.memzero(token.tajna);
    }
  }

  async tokeniSefa(sefId: string): Promise<TokenSefa[]> {
    return TokenUPopisu.array().parse(await this.posalji('GET', `/sefovi/${sefId}/tokeni`));
  }

  async opozoviToken(sefId: string, tokenId: string) {
    await this.posalji('DELETE', `/sefovi/${sefId}/tokeni/${tokenId}`);
  }

  // ---------- dnevnik (FZ09) ----------

  /** Dnevnik organizacije (samo vlasnik). Nazive sefova poslužitelj ne zna, pa ih dopisujemo ovdje. */
  async dnevnikOrganizacije(
    organizacijaId: string,
    f: FiltarDnevnika = {},
  ): Promise<UpisDnevnika[]> {
    const upisi = await this.dnevnik(`/organizacije/${organizacijaId}/dnevnik`, f);
    // sefovi iz projekata koje još nismo otvorili: učitamo ih jednom da dobijemo nazive
    if (upisi.some((u) => u.sefId && !this.naziviSefova.has(u.sefId)))
      for (const p of await this.projekti(organizacijaId)) await this.sefovi(p.id);
    return upisi.map((u) => this.uUpis(u));
  }

  /** Dnevnik jednog sefa (samo administrator sefa). */
  async dnevnikSefa(sefId: string, f: FiltarDnevnika = {}): Promise<UpisDnevnika[]> {
    return (await this.dnevnik(`/sefovi/${sefId}/dnevnik`, f)).map((u) => this.uUpis(u));
  }

  private async dnevnik(put: string, f: FiltarDnevnika) {
    const upit = new URLSearchParams(
      Object.entries(f)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]): [string, string] => [k, String(v)]),
    ).toString();
    return DnevnikUpis.array().parse(await this.posalji('GET', upit ? `${put}?${upit}` : put));
  }

  private uUpis(u: ReturnType<typeof DnevnikUpis.parse>): UpisDnevnika {
    return {
      id: u.id,
      vrijeme: u.vrijeme,
      radnja: u.radnja,
      tko: u.korisnik.email,
      cilj: u.cilj?.email ?? null,
      sef: u.sefId ? { id: u.sefId, naziv: this.naziviSefova.get(u.sefId) ?? null } : null,
      verzija: u.verzija,
      token: u.token,
    };
  }

  // ---------- pomoćno ----------

  private trebaSesija(): Sesija {
    if (!this.sesija) throw new GreskaApi(401, 'Potrebna prijava');
    return this.sesija;
  }

  private kljucSefa(sefId: string): Uint8Array {
    const k = this.kljuceviSefova.get(sefId);
    if (!k) throw new Error('Ključ sefa nije otključan: najprije učitaj popis sefova');
    return k;
  }

  private async posalji<T = unknown>(
    metoda: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    put: string,
    tijelo?: object,
  ): Promise<T> {
    const f = this.p.fetch ?? fetch;
    const zaglavlja: Record<string, string> = {};
    if (tijelo) zaglavlja['content-type'] = 'application/json';
    if (this.sesija) zaglavlja.authorization = `Bearer ${this.sesija.token}`;
    const odg = await f(`${this.p.adresa}${put}`, {
      // Vault koji visi ne smije zaustaviti pokretanje aplikacije: nakon 20 s CLI prelazi na spremljenu kopiju
      signal: AbortSignal.timeout(20_000),
      method: metoda,
      headers: zaglavlja,
      body: tijelo ? JSON.stringify(tijelo) : undefined,
    });
    const json = (await odg.json().catch(() => ({}))) as { greska?: string };
    if (odg.status === 409 && put.endsWith('/sadrzaj')) throw new Sukob();
    if (!odg.ok) throw new GreskaApi(odg.status, json.greska ?? `Greška ${odg.status}`);
    return json as T;
  }
}
