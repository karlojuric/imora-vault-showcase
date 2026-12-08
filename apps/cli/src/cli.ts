// Naredbe CLI-ja bez ovisnosti o terminalu: upiti i ispis dolaze izvana, pa se sve može testirati (FZ07, FZ08).
// Redoslijed ruta po naredbi: docs/dizajn/04-api-rute.md, "Klijent: od naredbe do rute".

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  GreskaApi,
  Imora,
  procitajSecretKey,
  procitajSefTokenom,
  type SadrzajSefa,
  StarijaVerzija,
  Sukob,
  type UpisDnevnika,
} from '@imora/klijent';
import { SESIJA_SATI, TOKEN } from '@imora/shared';
import { normalizirajAdresu, PREDLOZENA_ADRESA, porukaNedostupan } from './adresa';
import { procitajDotenv } from './dotenv';
import { GithubRepo, githubToken, NE_SALJE_SE } from './github';
import { DatotekaPoznatiKljucevi, DatotekaVerzije, type Mapa } from './mapa';
import { IME_VARIJABLE, pokreni } from './pokreni';
import type { SpremisteSesije } from './sesija';
import {
  AUTOMATSKA,
  nadjiIste,
  SupabaseProjekt,
  TOKEN_VARIJABLA,
  type Usporedba,
  usporedi,
} from './supabase';
import { nadjiVezu, zapisiVezu } from './veza-projekta';

/** CLI zadano traži radni dan; poslužitelj ne daje više od SESIJA_SATI.najvise (dopuna ADR-0008). */
export const ZADANO_SATI = 10;

export type Upit = {
  tekst(poruka: string, zadano?: string): Promise<string>;
  /** unos bez prikaza znakova (lozinka, Secret Key, vrijednost tajne) */
  tajno(poruka: string): Promise<string>;
  odaberi(poruka: string, opcije: { vrijednost: string; oznaka: string }[]): Promise<string>;
};

export type Ispis = {
  /** poruke za čovjeka: na stderr, da stdout ostane čist za `get` i preusmjeravanje */
  info(t: string): void;
  upozori(t: string): void;
  /** podaci: na stdout */
  ispisi(t: string): void;
};

export type Ovisnosti = {
  mapa: Mapa;
  spremiste: SpremisteSesije;
  /** undefined = nema terminala (npr. CI): umjesto pitanja greška s uputom */
  upit?: Upit;
  ispis: Ispis;
  cwd: string;
  /** adresa iz IMORA_ADRESA ili --adresa; inače iz racun.json */
  adresa?: string;
  /** servisni token iz IMORA_TOKEN (stroj, ADR-0009): ls, get i run čitaju njime, bez prijave */
  token?: string;
  fetch?: typeof fetch;
};

type Stavka = SadrzajSefa['stavke'][number];
/** 1 tajna, 2 tajne, 5 tajni, 11 tajni, 21 tajna (hrvatska množina) */
export const tajni = (n: number) => {
  const d = n % 10;
  const s = n % 100;
  if (d === 1 && s !== 11) return `${n} tajna`;
  if (d >= 2 && d <= 4 && (s < 12 || s > 14)) return `${n} tajne`;
  return `${n} tajni`;
};
/** Vault ne odgovara (mreža, poslužitelj ugašen, Caddy bez API-ja, isteklo čekanje): vrijeme za spremljenu kopiju. */
class VaultNedostupan extends Error {}
const nedostupan = (g: unknown) =>
  g instanceof VaultNedostupan ||
  (g instanceof GreskaApi && g.status >= 502) ||
  g instanceof TypeError || // fetch failed
  (g instanceof Error && (g.name === 'TimeoutError' || g.name === 'AbortError'));

const danas = () => new Date().toISOString().slice(0, 10); // isti oblik kao u webu

export class Cli {
  private imora: Imora | undefined;

  constructor(private readonly o: Ovisnosti) {}

  // ---------- prijava ----------

  /**
   * Prijava (FZ07): Secret Key se traži samo na novom uređaju i sprema tek NAKON uspješne prijave,
   * da se krivo prepisan ključ ne zapamti.
   */
  async login(opcije: { email?: string; adresa?: string; trajanje?: number } = {}) {
    const upit = this.trebaUpit();
    const racun = await this.o.mapa.racun();
    // zadana ili zapamćena adresa; inače pitaj, s Imorinim poslužiteljem kao prijedlogom (adresa.ts)
    const zadana = opcije.adresa ?? this.o.adresa ?? racun?.adresa;
    const adresa = normalizirajAdresu(
      zadana ?? (await upit.tekst('Adresa Vaulta (Enter za prijedlog)', PREDLOZENA_ADRESA)),
    );
    const email = (opcije.email ?? (await upit.tekst('E-mail', racun?.email))).trim().toLowerCase();
    const lozinka = await upit.tajno('Lozinka');
    // Secret Key pripada računu na jednom poslužitelju: isti e-mail na drugom poslužitelju je drugi račun
    const istiRacun = racun?.email === email && racun.adresa === adresa;
    const spremljen = istiRacun ? await this.o.mapa.secretKey() : undefined;
    const secretKey =
      spremljen ??
      procitajSecretKey(await upit.tajno('Secret Key (novi uređaj: prepiši iz kompleta, IMORA-…)'));

    const imora = this.noviKlijent(adresa);
    const sati = opcije.trajanje ?? ZADANO_SATI;
    if (!Number.isInteger(sati) || sati < 1 || sati > SESIJA_SATI.najvise)
      throw new Error(`Trajanje sesije: cijeli broj sati od 1 do ${SESIJA_SATI.najvise}.`);
    try {
      await imora.prijavi(email, lozinka, secretKey, sati);
    } catch (g) {
      if (nedostupan(g)) throw new Error(porukaNedostupan(adresa));
      throw g;
    }
    if (!spremljen) await this.o.mapa.spremiSecretKey(secretKey);
    // za prijavu bez mreže: sol i zaključani privatni ključ (šifrat); bez lozinke ništa ne otvaraju
    const offline = imora.offlineRacun();
    if (offline) await this.o.mapa.spremiOfflineRacun(adresa, offline);
    await this.o.mapa.spremiRacun({ email, adresa });
    await this.o.spremiste.spremi(adresa, imora.izveziSesiju());
    this.imora = imora;
    this.o.ispis.info(
      `Prijavljen/a kao ${email}. Sesija vrijedi ${sati} h (imora-vault logout je prekida ranije).`,
    );
  }

  /** Odjava: briše sesiju iz keychaina. Secret Key ostaje, osim ako se uređaj zaboravlja. */
  async logout(zaboraviUredaj = false) {
    const racun = await this.o.mapa.racun();
    if (racun) await this.o.spremiste.obrisi(racun.adresa);
    this.imora?.odjavi();
    this.imora = undefined;
    if (zaboraviUredaj) {
      await this.o.mapa.obrisiSecretKey();
      await this.o.mapa.obrisiOffline();
    }
    this.o.ispis.info(
      zaboraviUredaj
        ? 'Odjavljen/a, a Secret Key obrisan s ovog uređaja. Za iduću prijavu treba komplet.'
        : 'Odjavljen/a.',
    );
  }

  async whoami() {
    const racun = await this.o.mapa.racun();
    const sesija = racun && (await this.o.spremiste.procitaj(racun.adresa));
    if (!racun) return this.o.ispis.info('Nisi prijavljen/a na ovom uređaju.');
    const preostalo = sesija ? Math.round((sesija.istjece - Date.now()) / 60_000) : 0;
    this.o.ispis.ispisi(racun.email);
    this.o.ispis.info(
      `${racun.adresa} · ${preostalo > 0 ? `sesija još ${preostalo} min` : 'sesija istekla'}`,
    );
  }

  /** Spremljena sesija ako vrijedi, inače prijava (ako ima terminala). */
  private async prijavljen(): Promise<Imora> {
    if (this.imora) return this.imora;
    const racun = await this.o.mapa.racun();
    if (racun) {
      const adresa = this.o.adresa ?? racun.adresa;
      const z = await this.o.spremiste.procitaj(adresa);
      const imora = this.noviKlijent(adresa);
      if (z && z.email === racun.email && (await imora.obnoviSesiju(z))) {
        this.imora = imora;
        return imora;
      }
    }
    if (!this.o.upit) throw new Error('Nisi prijavljen/a. Pokreni: imora-vault login');
    // prije pitanja za lozinku: ako Vault ne odgovara, lozinka ide u prijavu bez mreže, a ne dvaput
    if (racun && !(await this.dostupan(this.o.adresa ?? racun.adresa))) throw new VaultNedostupan();
    if (racun) this.o.ispis.info('Sesija je istekla, prijavi se ponovno.');
    await this.login({ email: racun?.email });
    return this.imora as unknown as Imora;
  }

  // ---------- povezivanje direktorija sa sefom ----------

  /** setup: odabir organizacije, projekta i sefa → .imora.json u trenutnom direktoriju. */
  async setup() {
    const imora = await this.prijavljen();
    const upit = this.trebaUpit();
    const odaberi = async <T extends { id: string }>(
      poruka: string,
      popis: T[],
      oznaka: (x: T) => string,
    ): Promise<T> => {
      if (popis.length === 1 && popis[0]) return popis[0];
      const id = await upit.odaberi(
        poruka,
        popis.map((x) => ({ vrijednost: x.id, oznaka: oznaka(x) })),
      );
      return popis.find((x) => x.id === id) as T;
    };

    const organizacije = await imora.organizacije();
    if (organizacije.length === 0)
      throw new Error('Nemaš nijednu organizaciju: napravi je u webu.');
    const org = await odaberi('Organizacija', organizacije, (o) => o.naziv);
    const projekti = await imora.projekti(org.id);
    if (projekti.length === 0) throw new Error(`Organizacija ${org.naziv} nema projekata.`);
    const projekt = await odaberi('Projekt', projekti, (p) => p.naziv);
    const sefovi = (await this.otvoriSefove(imora, projekt.id)).filter((s) => s.naziv !== null);
    if (sefovi.length === 0)
      throw new Error(`Projekt ${projekt.naziv} nema sefova koje možeš otvoriti.`);
    const sef = await odaberi('Sef', sefovi, (s) => `${s.naziv} (${s.uloga})`);

    await zapisiVezu(this.o.cwd, { organizacijaId: org.id, projektId: projekt.id, sefId: sef.id });
    this.o.ispis.info(
      `Povezano: ${org.naziv} / ${projekt.naziv} / ${sef.naziv}.\n` +
        'Datoteka .imora.json sadrži samo ID-eve (bez naziva i tajni) i smije u git.',
    );
  }

  /** Sef iz .imora.json (ili po nazivu unutar istog projekta) s otključanim ključem. */
  private async sef(naziv?: string) {
    const nadjena = await nadjiVezu(this.o.cwd);
    if (!nadjena)
      throw new Error('Ovaj direktorij nije povezan sa sefom. Pokreni: imora-vault setup');
    const imora = await this.prijavljen();
    const sefovi = await this.otvoriSefove(imora, nadjena.veza.projektId);
    // Usporedba bez razlike u velikim slovima, razmacima i zapisu slova (č kao jedan znak ili c + kvačica):
    // naziv iz terminala i naziv upisan u webu ne moraju biti bajt po bajt isti.
    const isti = (a: string, b: string) =>
      a.normalize('NFC').trim().toLocaleLowerCase('hr') ===
      b.normalize('NFC').trim().toLocaleLowerCase('hr');
    const sef = naziv
      ? sefovi.find((s) => s.naziv !== null && isti(s.naziv, naziv))
      : sefovi.find((s) => s.id === nadjena.veza.sefId);
    if (!sef) {
      // nazivi sefova koje ionako smiješ vidjeti (šifrirani su, a otvara ih tvoj ključ)
      const vidljivi = sefovi.flatMap((s) => (s.naziv === null ? [] : [`"${s.naziv}"`]));
      throw new Error(
        naziv
          ? `U projektu nema sefa "${naziv.normalize('NFC').trim()}" kojem si član. Tvoji sefovi u projektu: ${vidljivi.join(', ') || 'nijedan'}.`
          : 'Povezani sef više ne postoji ili više nisi njegov član.',
      );
    }
    if (sef.naziv === null)
      throw new Error(
        'Ključ ovog sefa zaključao je član čiji ključ nisi potvrdio/la. ' +
          'Usporedi sigurnosni broj: imora-vault provjeri <e-mail te osobe>',
      );
    return { imora, sef: { ...sef, naziv: sef.naziv } };
  }

  // ---------- provjera ključa (ADR-0002) ----------

  /** provjeri <email>: usporedba sigurnosnog broja u terminalu, isto kao dijalog u webu. */
  async provjeri(email: string) {
    const imora = await this.prijavljen();
    if (!(await this.provjeriOsobu(imora, { email: email.trim().toLowerCase() })))
      throw new Error('Nije potvrđeno. Ništa nije zapamćeno.');
  }

  /**
   * Sefovi projekta s otvorenim ključevima. Ako je neki ključ zaključao član kojeg još nismo provjerili,
   * ponudimo usporedbu sigurnosnog broja (samo u terminalu) i nakon potvrde učitamo ponovno.
   */
  private async otvoriSefove(imora: Imora, projektId: string) {
    let sefovi = await imora.sefovi(projektId); // ovdje se otvaraju ključevi sefova
    if (!this.o.upit) return sefovi;
    const posiljatelji = new Set(
      sefovi.flatMap((s) => (s.naziv === null && s.posiljatelj ? [s.posiljatelj] : [])),
    );
    let potvrdeno = false;
    for (const userId of posiljatelji) {
      this.o.ispis.info('Sef ti je dao član čiji ključ još nisi provjerio/la.');
      if (await this.provjeriOsobu(imora, { userId })) potvrdeno = true;
    }
    if (potvrdeno) sefovi = await imora.sefovi(projektId);
    return sefovi;
  }

  private async provjeriOsobu(imora: Imora, upit: { email: string } | { userId: string }) {
    const o = await imora.osoba(upit);
    if (o.stanje === 'provjeren') {
      this.o.ispis.info(`${o.email} je već provjeren/a.`);
      return true;
    }
    if (o.stanje === 'promijenjen')
      this.o.ispis.upozori(
        `Ključ osobe ${o.email} promijenio se od zadnje provjere. To je u redu samo ako je ` +
          'napravila novi račun; inače netko (možda i poslužitelj) podmeće svoj ključ.',
      );
    this.o.ispis.info(
      `Sigurnosni broj s ${o.email}:\n\n    ${o.sigurnosniBroj}\n\n` +
        'Javi se toj osobi uživo ili telefonom. Ona u svojoj Imori vidi isti broj. ' +
        'Usporedite svih 8 skupina, jednu po jednu.',
    );
    // "ne" je prvi: Enter bez čitanja ne smije potvrditi
    const odgovor = await this.trebaUpit().odaberi('Jesu li brojevi isti?', [
      { vrijednost: 'ne', oznaka: 'Ne ili nisam siguran/na' },
      { vrijednost: 'da', oznaka: 'Da, svih 8 skupina je isto' },
    ]);
    if (odgovor !== 'da') return false;
    await imora.potvrdiOsobu(o);
    this.o.ispis.info(`${o.email} je provjeren/a.`);
    return true;
  }

  // ---------- tajne ----------

  /** ls: samo nazivi i datum izmjene, nikad vrijednosti. */
  async ls(opcije: { sef?: string; prihvatiStariju?: boolean } = {}) {
    const { sadrzaj, verzija, naziv, uloga } = await this.procitaj(
      opcije.sef,
      opcije.prihvatiStariju,
    );
    this.o.ispis.info(`${naziv} · ${uloga} · verzija ${verzija}`);
    if (sadrzaj.stavke.length === 0) return this.o.ispis.info('Sef je prazan.');
    const sirina = Math.max(...sadrzaj.stavke.map((s) => s.naziv.length));
    for (const s of sadrzaj.stavke)
      this.o.ispis.ispisi(`${s.naziv.padEnd(sirina)}  ${s.izmijenjeno}`);
  }

  /** get: vrijednost jedne tajne na stdout (za `$(imora-vault get X)`); korisnik odlučuje gdje završi. */
  async get(naziv: string, opcije: { sef?: string } = {}) {
    const { sadrzaj, naziv: sef } = await this.procitaj(opcije.sef);
    const s = sadrzaj.stavke.find((x) => x.naziv === naziv);
    if (!s) throw new Error(`U sefu ${sef} nema tajne ${naziv}.`);
    this.o.ispis.ispisi(s.vrijednost);
  }

  /**
   * env: cijeli sef kao NAZIV=vrijednost na stdout, za `docker run --env-file` i `. datoteka` u ljusci.
   * Namijenjeno stroju (ADR-0009) koji tajne drži u RAM-u (/run), a ne u datoteci na disku.
   * Format nema navodnika ni višerednih vrijednosti (Docker ih ne podržava), pa se takve odbijaju
   * umjesto da se tiho pokvare; višeredne (npr. PEM) se čitaju s `get` u zasebnu datoteku.
   */
  async env(opcije: { sef?: string } = {}) {
    const { sadrzaj, naziv } = await this.procitaj(opcije.sef);
    const visered = sadrzaj.stavke.filter((s) => /[\r\n]/.test(s.vrijednost)).map((s) => s.naziv);
    const neispravna = sadrzaj.stavke
      .filter((s) => !IME_VARIJABLE.test(s.naziv))
      .map((s) => s.naziv);
    for (const n of neispravna)
      this.o.ispis.upozori(`Preskačem "${n}": nije ispravno ime varijable okružja.`);
    if (visered.length)
      this.o.ispis.upozori(
        `Preskačem višeredne (čitaj ih s get u datoteku): ${visered.join(', ')}`,
      );
    const redovi = sadrzaj.stavke
      .filter((s) => !visered.includes(s.naziv) && !neispravna.includes(s.naziv))
      .map((s) => `${s.naziv}=${s.vrijednost}`);
    this.o.ispis.info(`${tajni(redovi.length)} iz sefa ${naziv}`);
    for (const r of redovi) this.o.ispis.ispisi(r);
  }

  /**
   * set NAZIV=vrijednost … ili set NAZIV (vrijednost se upiše skriveno, pa ne ostaje u povijesti ljuske).
   */
  async set(parovi: string[], opcije: { sef?: string } = {}) {
    const promjene = new Map<string, string>();
    for (const p of parovi) {
      const i = p.indexOf('=');
      const naziv = i === -1 ? p : p.slice(0, i);
      const vrijednost =
        i === -1 ? await this.trebaUpit().tajno(`Vrijednost za ${naziv}`) : p.slice(i + 1);
      if (!naziv) throw new Error(`Neispravno: "${p}" (očekuje se NAZIV=vrijednost)`);
      if (!IME_VARIJABLE.test(naziv))
        this.o.ispis.upozori(`${naziv} nije ispravno ime varijable okružja: run će ga preskočiti.`);
      promjene.set(naziv, vrijednost);
    }
    const { sef, verzija } = await this.izmijeni(opcije.sef, (stavke) => {
      const nove = stavke.map((s) =>
        promjene.has(s.naziv)
          ? { ...s, vrijednost: promjene.get(s.naziv) ?? '', izmijenjeno: danas() }
          : s,
      );
      for (const [naziv, vrijednost] of promjene)
        if (!stavke.some((s) => s.naziv === naziv))
          nove.push({ naziv, vrijednost, izmijenjeno: danas() });
      return nove;
    });
    this.o.ispis.info(
      `Spremljeno u ${sef} (verzija ${verzija}): ${[...promjene.keys()].join(', ')}`,
    );
  }

  /**
   * import .env: sve tajne iz datoteke u povezani sef, u jednoj novoj verziji. Prije spremanja pokaže koje
   * su nove, koje se mijenjaju i koje su iste, i pita za potvrdu (bez terminala treba --da).
   * Datoteku nakon uvoza treba obrisati: cijela je svrha da tajne ne leže na disku.
   */
  async import(datoteka: string, opcije: { sef?: string; da?: boolean } = {}) {
    const tekst = await readFile(resolve(this.o.cwd, datoteka), 'utf8');
    const { parovi, greske } = procitajDotenv(tekst);
    for (const g of greske) this.o.ispis.upozori(`${datoteka}, ${g} (preskočeno)`);
    if (parovi.length === 0) throw new Error(`U ${datoteka} nema nijednog para NAZIV=vrijednost.`);
    const uvoz = new Map(parovi.map((p) => [p.naziv, p.vrijednost])); // zadnji isti naziv pobjeđuje

    const { imora, sef } = await this.sef(opcije.sef);
    const { sadrzaj } = await imora.otvoriSef(sef.id);
    const staro = new Map(sadrzaj.stavke.map((s) => [s.naziv, s.vrijednost]));
    const nove = [...uvoz.keys()].filter((n) => !staro.has(n));
    const mijenjaju = [...uvoz.keys()].filter((n) => staro.has(n) && staro.get(n) !== uvoz.get(n));
    const iste = uvoz.size - nove.length - mijenjaju.length;

    this.o.ispis.info(`${datoteka} → sef ${sef.naziv}`);
    if (nove.length) this.o.ispis.info(`  nove (${nove.length}): ${nove.join(', ')}`);
    if (mijenjaju.length)
      this.o.ispis.info(`  mijenjaju se (${mijenjaju.length}): ${mijenjaju.join(', ')}`);
    if (iste) this.o.ispis.info(`  već iste: ${tajni(iste)}`);
    if (!nove.length && !mijenjaju.length) return this.o.ispis.info('Nema promjena.');

    if (!opcije.da) {
      if (!this.o.upit) throw new Error('Bez terminala dodaj --da za potvrdu uvoza.');
      const odg = await this.o.upit.odaberi('Spremiti?', [
        { vrijednost: 'ne', oznaka: 'Ne' },
        { vrijednost: 'da', oznaka: `Da, spremi ${tajni(nove.length + mijenjaju.length)}` },
      ]);
      if (odg !== 'da') return this.o.ispis.info('Ništa nije spremljeno.');
    }
    await this.set(
      [...nove, ...mijenjaju].map((n) => `${n}=${uvoz.get(n)}`),
      { sef: opcije.sef },
    );
    this.o.ispis.upozori(
      `Provjeri u sefu pa obriši ${datoteka}: tajne više ne trebaju ležati na disku.`,
    );
  }

  async unset(nazivi: string[], opcije: { sef?: string } = {}) {
    const { sef, verzija } = await this.izmijeni(opcije.sef, (stavke) => {
      const nema = nazivi.filter((n) => !stavke.some((s) => s.naziv === n));
      if (nema.length) throw new Error(`Nema tajne: ${nema.join(', ')}`);
      return stavke.filter((s) => !nazivi.includes(s.naziv));
    });
    this.o.ispis.info(`Obrisano iz ${sef} (verzija ${verzija}): ${nazivi.join(', ')}`);
  }

  /**
   * Izmjena po ključu: ako je netko u međuvremenu spremio novu verziju (Sukob), učitamo njegovu i
   * primijenimo iste promjene ponovno. Sigurno je jer set/unset mijenjaju samo navedene nazive.
   */
  private async izmijeni(naziv: string | undefined, promjena: (s: Stavka[]) => Stavka[]) {
    const { imora, sef } = await this.sef(naziv);
    if (sef.uloga === 'citanje') throw new Error(`Za sef ${sef.naziv} imaš samo pravo čitanja.`);
    for (let pokusaj = 1; ; pokusaj++) {
      const { sadrzaj, verzija } = await imora.otvoriSef(sef.id);
      try {
        const nova = await imora.spremiSef(sef.id, { stavke: promjena(sadrzaj.stavke) }, verzija);
        return { sef: sef.naziv, verzija: nova };
      } catch (g) {
        if (!(g instanceof Sukob) || pokusaj >= 3) throw g;
      }
    }
  }

  // ---------- dnevnik (FZ09) ----------

  /** log: dnevnik povezanog sefa (administrator) ili cijele organizacije (--organizacija, vlasnik). */
  async log(
    opcije: {
      sef?: string;
      organizacija?: boolean;
      od?: string;
      do?: string;
      koliko?: string;
    } = {},
  ) {
    const f = { od: opcije.od, do: opcije.do, koliko: Number(opcije.koliko ?? 30) };
    let upisi: UpisDnevnika[];
    if (opcije.organizacija) {
      const nadjena = await nadjiVezu(this.o.cwd);
      if (!nadjena)
        throw new Error('Ovaj direktorij nije povezan sa sefom. Pokreni: imora-vault setup');
      upisi = await (await this.prijavljen()).dnevnikOrganizacije(nadjena.veza.organizacijaId, f);
    } else {
      const { imora, sef } = await this.sef(opcije.sef);
      if (sef.uloga !== 'administrator')
        throw new Error(`Dnevnik sefa ${sef.naziv} vidi samo administrator.`);
      upisi = await imora.dnevnikSefa(sef.id, f);
    }
    if (upisi.length === 0) return this.o.ispis.info('Nema upisa.');
    for (const u of upisi) {
      const kada = u.vrijeme.slice(0, 16).replace('T', ' ');
      const sef = opcije.organizacija && u.sef ? `  [${u.sef.naziv ?? u.sef.id.slice(0, 8)}]` : '';
      const verzija = u.verzija !== null ? ` v${u.verzija}` : '';
      const cilj = u.cilj ? ` → ${u.cilj}` : '';
      this.o.ispis.ispisi(`${kada}  ${u.tko}  ${u.radnja}${verzija}${cilj}${sef}`);
    }
  }

  // ---------- run ----------

  /**
   * run -- naredba (FZ08): tajne iz sefa → varijable okružja podprocesa. Vraća izlazni kod podprocesa.
   * Prije pokretanja brišemo ključeve iz memorije: dok aplikacija radi, CLI ne drži ni privatni ključ ni ključ sefa.
   */
  async run(naredba: string[], opcije: { sef?: string } = {}): Promise<number> {
    if (naredba.length === 0) throw new Error('Navedi naredbu, npr. imora-vault run -- npm start');
    const { sadrzaj, naziv } = await this.procitaj(opcije.sef);
    const tajne: Record<string, string> = {};
    for (const s of sadrzaj.stavke) {
      if (IME_VARIJABLE.test(s.naziv)) tajne[s.naziv] = s.vrijednost;
      else this.o.ispis.upozori(`Preskačem "${s.naziv}": nije ispravno ime varijable okružja.`);
    }
    this.imora?.odjavi(); // samo memorija; sesija u keychainu ostaje za iduću naredbu
    this.imora = undefined;
    this.o.ispis.info(
      `${tajni(Object.keys(tajne).length)} iz sefa ${naziv} → ${naredba.join(' ')}`,
    );
    // tajne nadjačavaju istoimene varijable iz ljuske: vrijedi ono što je u sefu.
    // IMORA_TOKEN ne ide dalje: aplikacija treba tajne, a ne pristup sefu (najmanje ovlasti)
    const { IMORA_TOKEN: _token, ...okruzje } = process.env;
    return pokreni(naredba, { ...okruzje, ...tajne }, this.o.cwd);
  }

  /**
   * Sadržaj sefa za ls, get i run: servisnim tokenom (stroj) ako je postavljen IMORA_TOKEN, inače kao osoba.
   * Token zna samo jedan sef, pa --sef s njim nema smisla.
   */
  private async procitaj(nazivSefa?: string, prihvatiStariju = false) {
    if (this.o.token) {
      if (nazivSefa) throw new Error('S IMORA_TOKEN se čita samo sef za koji je token napravljen.');
      if (!this.o.adresa)
        throw new Error(
          'Uz IMORA_TOKEN postavi i IMORA_ADRESA (npr. https://vault.example.com/api).',
        );
      const r = await procitajSefTokenom(this.o.adresa, this.o.token, this.o.fetch);
      return {
        sadrzaj: r.sadrzaj,
        verzija: r.verzija,
        naziv: `${r.sefId.slice(0, 8)} (token)`,
        uloga: 'citanje',
      };
    }
    try {
      const { imora, sef } = await this.sef(nazivSefa);
      if (prihvatiStariju) {
        // svjesna odluka korisnika: zaboravi zapamćeni broj, pa sef prihvaća ono što poslužitelj sada ima
        await new DatotekaVerzije(this.o.mapa).zaboravi(sef.id);
        this.o.ispis.upozori(
          `Prihvaćam verziju sefa ${sef.naziv} koju poslužitelj sada ima, iako je starija od zapamćene.`,
        );
      }
      const { sadrzaj, verzija } = await imora.otvoriSef(sef.id).catch((g: unknown) => {
        if (g instanceof StarijaVerzija)
          throw new Error(
            `${g.message} Kad je potvrđeno: imora-vault ls --sef "${sef.naziv}" --prihvati-stariju`,
          );
        throw g;
      });
      // kopija za dan kad Vault ne odgovara: samo šifrati, isti kao na poslužitelju
      const kopija = imora.zapisZaOffline(sef.id);
      if (kopija) await this.o.mapa.spremiOfflineSef(kopija).catch(() => {});
      return { sadrzaj, verzija, naziv: sef.naziv, uloga: sef.uloga };
    } catch (g) {
      if (!nedostupan(g)) throw g;
      return this.procitajBezMreze(nazivSefa);
    }
  }

  /**
   * Vault ne odgovara: povezani sef iz spremljene kopije. Ključ za otvaranje je sesija iz keychaina ili,
   * ako je istekla, lozinka i Secret Key (isto izvođenje kao pri prijavi). Samo čitanje: set i unset trebaju mrežu.
   */
  private async procitajBezMreze(nazivSefa?: string) {
    if (nazivSefa)
      throw new Error('Vault ne odgovara, a bez mreže radi samo povezani sef (bez --sef).');
    const nadjena = await nadjiVezu(this.o.cwd);
    const racun = await this.o.mapa.racun();
    const kopija = nadjena && (await this.o.mapa.offlineSef(nadjena.veza.sefId));
    if (!racun || !kopija)
      throw new Error(
        'Vault ne odgovara, a na ovom uređaju nema spremljene kopije ovog sefa ' +
          '(nastaje pri prvom čitanju dok Vault radi).',
      );
    const adresa = this.o.adresa ?? racun.adresa;
    const imora = this.noviKlijent(adresa);
    const z = await this.o.spremiste.procitaj(adresa);
    if (!(z && z.email === racun.email && (await imora.obnoviSesiju(z)))) {
      const offline = await this.o.mapa.offlineRacun(adresa);
      const secretKey = await this.o.mapa.secretKey();
      if (!offline || !secretKey || !this.o.upit)
        throw new Error(
          'Vault ne odgovara, a sesija je istekla: prijava bez mreže treba terminal i prijašnju prijavu na ovom uređaju.',
        );
      await imora.prijaviOffline(
        offline,
        await this.o.upit.tajno('Lozinka (Vault ne odgovara, otvaram spremljenu kopiju)'),
        secretKey,
      );
    }
    const r = await imora.otvoriOffline(kopija);
    this.imora = imora;
    this.o.ispis.upozori(
      `Vault ne odgovara: koristim kopiju sefa ${r.naziv} od ${kopija.spremljeno.slice(0, 16).replace('T', ' ')} UTC ` +
        `(verzija ${r.verzija}). Promjene spremljene nakon toga nisu tu.`,
    );
    return { sadrzaj: r.sadrzaj, verzija: r.verzija, naziv: r.naziv, uloga: 'citanje' as const };
  }

  /** Brza provjera odgovara li Vault (5 s), bez prijave i bez nuspojava. */
  private async dostupan(adresa: string) {
    try {
      const odg = await (this.o.fetch ?? fetch)(`${adresa}/token/sef`, {
        signal: AbortSignal.timeout(5000),
      });
      return odg.status < 502;
    } catch {
      return false;
    }
  }

  // ---------- integracija: tajne Supabase Edge funkcija ----------

  /** Projekt na Supabaseu s tokenom iz sefa (SUPABASE_ACCESS_TOKEN) ili iz okružja. */
  private supabaseProjekt(ref: string, stavke: Stavka[]) {
    const token =
      stavke.find((s) => s.naziv === TOKEN_VARIJABLA)?.vrijednost ?? process.env[TOKEN_VARIJABLA];
    if (!token)
      throw new Error(
        `Treba ${TOKEN_VARIJABLA} (supabase.com → Account → Access Tokens), u sefu ili u okružju.`,
      );
    return new SupabaseProjekt(token, ref, this.o.fetch);
  }

  /** Tajne koje idu funkcijama: bez SUPABASE_* (postavlja ih Supabase, uključujući pristupni token). */
  private zaFunkcije(stavke: Stavka[]) {
    return new Map(
      stavke
        .filter((s) => !AUTOMATSKA.test(s.naziv) && IME_VARIJABLE.test(s.naziv))
        .map((s) => [s.naziv, s.vrijednost]),
    );
  }

  private ispisiUsporedbu(u: Usporedba) {
    const red = (oznaka: string, nazivi: string[]) => {
      if (nazivi.length) this.o.ispis.ispisi(`${oznaka} (${nazivi.length}): ${nazivi.join(', ')}`);
    };
    red('isto', u.iste);
    red('RAZLIČITO', u.razlicite);
    red('samo u Vaultu', u.samoUVaultu);
    red('samo na Supabaseu', u.samoNaSupabaseu);
  }

  /** supabase usporedi: po SHA-256, bez ijedne vrijednosti u ispisu. */
  async supabaseUsporedi(opcije: { projekt: string; sef?: string }) {
    const { sadrzaj, naziv } = await this.procitaj(opcije.sef);
    const sb = this.supabaseProjekt(opcije.projekt, sadrzaj.stavke);
    this.o.ispis.info(`sef ${naziv} ↔ Supabase ${opcije.projekt} (usporedba po SHA-256)`);
    this.ispisiUsporedbu(usporedi(this.zaFunkcije(sadrzaj.stavke), await sb.hashevi()));
  }

  /**
   * supabase posalji: Vault je izvor istine. Šalju se samo nove i promijenjene tajne, uz potvrdu;
   * tajne koje postoje samo na Supabaseu ostaju (brisanje je ručno, da se ništa ne izgubi slučajno).
   */
  async supabasePosalji(opcije: { projekt: string; sef?: string; da?: boolean }) {
    const { sadrzaj, naziv } = await this.procitaj(opcije.sef);
    const sb = this.supabaseProjekt(opcije.projekt, sadrzaj.stavke);
    const vault = this.zaFunkcije(sadrzaj.stavke);
    const u = usporedi(vault, await sb.hashevi());
    this.ispisiUsporedbu(u);
    const salje = [...u.samoUVaultu, ...u.razlicite];
    if (salje.length === 0)
      return this.o.ispis.info('Supabase već ima iste vrijednosti. Ništa nije poslano.');
    if (!opcije.da) {
      if (!this.o.upit) throw new Error('Bez terminala dodaj --da za potvrdu slanja.');
      const odg = await this.o.upit.odaberi(`Poslati na Supabase iz sefa ${naziv}?`, [
        { vrijednost: 'ne', oznaka: 'Ne' },
        { vrijednost: 'da', oznaka: `Da, pošalji ${tajni(salje.length)}` },
      ]);
      if (odg !== 'da') return this.o.ispis.info('Ništa nije poslano.');
    }
    await sb.postavi(salje.map((n) => ({ name: n, value: vault.get(n) ?? '' })));
    // provjera nakon slanja: hashevi na Supabaseu moraju odgovarati Vaultu
    const nakon = usporedi(vault, await sb.hashevi());
    if (nakon.razlicite.length || nakon.samoUVaultu.length)
      throw new Error(
        `Nakon slanja se i dalje razlikuje: ${[...nakon.razlicite, ...nakon.samoUVaultu].join(', ')}`,
      );
    this.o.ispis.info(
      `Poslano: ${salje.join(', ')}. Provjereno po SHA-256. Funkcije dobivaju nove vrijednosti pri sljedećem pozivu.`,
    );
  }

  /** supabase trazi: koje tajne funkcija već postoje u sefovima ovog projekta (iste vrijednosti po hashu). */
  async supabaseTrazi(opcije: { projekt: string; sef: string[] }) {
    if (opcije.sef.length === 0) throw new Error('Navedi barem jedan --sef u kojem se traži.');
    const izvori: { sef: string; naziv: string; vrijednost: string }[] = [];
    const sve: Stavka[] = [];
    for (const s of opcije.sef) {
      const { sadrzaj } = await this.procitaj(s);
      sve.push(...sadrzaj.stavke);
      for (const st of sadrzaj.stavke)
        izvori.push({ sef: s, naziv: st.naziv, vrijednost: st.vrijednost });
    }
    const sb = this.supabaseProjekt(opcije.projekt, sve);
    for (const r of nadjiIste(izvori, await sb.hashevi()))
      this.o.ispis.ispisi(
        `${r.naziv}  ${r.isto.length ? `= ${r.isto.join(', ')}` : '— nema u Vaultu'}`,
      );
  }

  // ---------- integracija: tajne za GitHub Actions ----------

  private async githubRepo(repo: string, stavke: Stavka[]) {
    const izSefa = stavke.find((s) => s.naziv === 'GITHUB_TOKEN')?.vrijednost;
    return new GithubRepo(await githubToken(izSefa), repo, this.o.fetch);
  }

  /** Tajne koje idu u Actions: valjani nazivi, bez GITHUB_* i GH_TOKEN. */
  private zaGithub(stavke: Stavka[]) {
    return new Map(
      stavke
        .filter((s) => !NE_SALJE_SE.test(s.naziv) && IME_VARIJABLE.test(s.naziv))
        .map((s) => [s.naziv, s.vrijednost]),
    );
  }

  /** github usporedi: samo nazivi, jer GitHub vrijednosti (ni hash) ne vraća. */
  async githubUsporedi(opcije: { repo: string; sef?: string }) {
    const { sadrzaj, naziv } = await this.procitaj(opcije.sef);
    const gh = await (await this.githubRepo(opcije.repo, sadrzaj.stavke)).nazivi();
    const vault = this.zaGithub(sadrzaj.stavke);
    this.o.ispis.info(
      `sef ${naziv} ↔ GitHub ${opcije.repo} (GitHub ne otkriva vrijednosti, samo nazive)`,
    );
    const red = (oznaka: string, nazivi: string[]) => {
      if (nazivi.length)
        this.o.ispis.ispisi(`${oznaka} (${nazivi.length}): ${nazivi.sort().join(', ')}`);
    };
    red(
      'u oba',
      [...vault.keys()].filter((n) => gh.has(n)),
    );
    red(
      'samo u Vaultu',
      [...vault.keys()].filter((n) => !gh.has(n)),
    );
    red(
      'samo na GitHubu',
      [...gh.keys()].filter((n) => !vault.has(n)),
    );
  }

  /**
   * github posalji: sve tajne iz sefa, šifrirane javnim ključem repoa. Bez hasha se ne zna što je
   * promijenjeno, pa se šalje sve; tajne samo na GitHubu ostaju (brisanje je ručno).
   */
  async githubPosalji(opcije: { repo: string; sef?: string; da?: boolean }) {
    const { sadrzaj, naziv } = await this.procitaj(opcije.sef);
    const repo = await this.githubRepo(opcije.repo, sadrzaj.stavke);
    const vault = this.zaGithub(sadrzaj.stavke);
    if (vault.size === 0) return this.o.ispis.info(`U sefu ${naziv} nema tajni za GitHub.`);
    const nazivi = [...vault.keys()].sort();
    this.o.ispis.ispisi(`šalje se (${nazivi.length}): ${nazivi.join(', ')}`);
    if (!opcije.da) {
      if (!this.o.upit) throw new Error('Bez terminala dodaj --da za potvrdu slanja.');
      const odg = await this.o.upit.odaberi(`Poslati u ${opcije.repo} iz sefa ${naziv}?`, [
        { vrijednost: 'ne', oznaka: 'Ne' },
        { vrijednost: 'da', oznaka: `Da, pošalji ${tajni(nazivi.length)}` },
      ]);
      if (odg !== 'da') return this.o.ispis.info('Ništa nije poslano.');
    }
    await repo.postavi(nazivi.map((n) => ({ name: n, value: vault.get(n) ?? '' })));
    const nakon = await repo.nazivi();
    const nedostaje = nazivi.filter((n) => !nakon.has(n));
    if (nedostaje.length) throw new Error(`Na GitHubu i dalje nema: ${nedostaje.join(', ')}`);
    this.o.ispis.info(
      `Poslano u ${opcije.repo}: ${nazivi.join(', ')}. Radni tokovi ih dobivaju pri sljedećem pokretanju.`,
    );
  }

  // ---------- servisni tokeni (ADR-0009) ----------

  /** token novi <naziv>: zapis se ispiše JEDNOM na stdout; Vault ga ne može ponovno pokazati. */
  async tokenNovi(naziv: string, opcije: { sef?: string; dana?: number } = {}) {
    const dana = opcije.dana ?? TOKEN.zadanoDana;
    if (!Number.isInteger(dana) || dana < 1 || dana > TOKEN.najviseDana)
      throw new Error(`Trajanje tokena: cijeli broj dana od 1 do ${TOKEN.najviseDana}.`);
    const { imora, sef } = await this.sef(opcije.sef);
    if (sef.uloga !== 'administrator')
      throw new Error(`Servisni token za sef ${sef.naziv} može napraviti samo administrator.`);
    const t = await imora.napraviToken(sef.id, naziv, dana);
    this.o.ispis.info(
      `Servisni token "${naziv}" za sef ${sef.naziv}, vrijedi do ${t.istjece.slice(0, 10)}.\n` +
        'Prikazuje se samo sada: spremi ga u tajne stroja (npr. GitHub secret IMORA_TOKEN). ' +
        'Tko ga ima, čita ovaj sef.',
    );
    this.o.ispis.ispisi(t.zapis);
  }

  async tokenLs(opcije: { sef?: string } = {}) {
    const { imora, sef } = await this.sef(opcije.sef);
    const popis = await imora.tokeniSefa(sef.id);
    if (popis.length === 0) return this.o.ispis.info(`Sef ${sef.naziv} nema servisnih tokena.`);
    for (const t of popis) {
      const zadnja = t.zadnjaUpotreba ? t.zadnjaUpotreba.slice(0, 16).replace('T', ' ') : 'nikad';
      this.o.ispis.ispisi(
        `${t.id}  ${t.naziv}  do ${t.istjece.slice(0, 10)}  zadnja upotreba ${zadnja}  (${t.napravio})`,
      );
    }
  }

  async tokenOpozovi(tokenId: string, opcije: { sef?: string } = {}) {
    const { imora, sef } = await this.sef(opcije.sef);
    await imora.opozoviToken(sef.id, tokenId);
    this.o.ispis.info(
      `Token ${tokenId.slice(0, 8)} opozvan: poslužitelj mu više ne daje sef. ` +
        'Ako je token procurio, provedi i opoziv u sefu (novi ključ sefa).',
    );
  }

  // ---------- pomoćno ----------

  private noviKlijent(adresa: string): Imora {
    const imora: Imora = new Imora({
      adresa,
      fetch: this.o.fetch,
      poznatiKljucevi: new DatotekaPoznatiKljucevi(this.o.mapa, () => imora.email),
      zapamceneVerzije: new DatotekaVerzije(this.o.mapa),
    });
    return imora;
  }

  private trebaUpit(): Upit {
    if (!this.o.upit)
      throw new Error('Ova naredba treba terminal za unos (nema ga, npr. u CI-ju).');
    return this.o.upit;
  }

  /** Poslužitelj je odbio token (istekao ili opozvan): brišemo sesiju da sljedeća naredba traži prijavu. */
  async nevaljanaSesija(g: unknown): Promise<boolean> {
    // stroj s tokenom nema sesiju: njegova 401 znači da token ne vrijedi, a poruku daje sama greška
    if (this.o.token || !(g instanceof GreskaApi) || g.status !== 401) return false;
    const racun = await this.o.mapa.racun();
    if (racun) await this.o.spremiste.obrisi(racun.adresa);
    return true;
  }
}
