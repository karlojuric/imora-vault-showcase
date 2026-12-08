// Mapa ~/.imora: ono što CLI trajno drži na uređaju (ADR-0001, ADR-0002, dokument 1).
//   racun.json             e-mail i adresa poslužitelja (nije tajno)
//   secret-key             Secret Key ovog uređaja; bez lozinke s njim nitko ne može ništa
//   poznati-kljucevi.json  provjereni javni ključevi drugih osoba, da poslužitelj ne može podmetnuti drugi
//   verzije-sefova.json    najviša viđena verzija svakog sefa, da poslužitelj ne može vratiti stariju (T2)
//   offline/               ŠIFRATI zadnje pročitane verzije sefova i zaključani privatni ključ, za rad kad Vault
//                          ne odgovara; bez lozinke i Secret Keya (ili sesije iz keychaina) ne otvaraju se
// Tajne iz sefova ovdje nikad ne dolaze: `run` ih drži samo u memoriji i u okružju podprocesa.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  type OfflineRacun,
  type OfflineSef,
  type PoznatiKljucevi,
  procitajSecretKey,
  type ZapamceneVerzije,
  zapisiSecretKey,
} from '@imora/klijent';
import { izBase64, uBase64 } from '@imora/shared';

export type Racun = { email: string; adresa: string };

export class Mapa {
  constructor(readonly put = process.env.IMORA_MAPA ?? join(homedir(), '.imora')) {}

  private async procitaj(ime: string): Promise<string | undefined> {
    try {
      return await readFile(join(this.put, ime), 'utf8');
    } catch (g) {
      if ((g as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw g;
    }
  }

  /**
   * Prava 0700 za mapu i 0600 za datoteke: na Linuxu i macOS-u čita samo vlasnik.
   * Na Windowsima Node ta prava ignorira, ali korisnička mapa je ionako dostupna samo vlasniku (ACL).
   */
  private async zapisi(ime: string, sadrzaj: string) {
    await mkdir(this.put, { recursive: true, mode: 0o700 });
    await writeFile(join(this.put, ime), sadrzaj, { mode: 0o600 });
  }

  async racun(): Promise<Racun | undefined> {
    const t = await this.procitaj('racun.json');
    return t ? (JSON.parse(t) as Racun) : undefined;
  }

  spremiRacun(r: Racun) {
    return this.zapisi('racun.json', `${JSON.stringify(r, null, 2)}\n`);
  }

  async secretKey(): Promise<Uint8Array | undefined> {
    const t = await this.procitaj('secret-key');
    return t ? procitajSecretKey(t) : undefined;
  }

  /** Isti zapis kao u kompletu za hitne slučajeve (IMORA-…), da se može i ručno prepisati. */
  spremiSecretKey(kljuc: Uint8Array) {
    return this.zapisi('secret-key', `${zapisiSecretKey(kljuc)}\n`);
  }

  obrisiSecretKey() {
    return rm(join(this.put, 'secret-key'), { force: true });
  }

  async poznatiKljucevi(): Promise<Record<string, string>> {
    const t = await this.procitaj('poznati-kljucevi.json');
    return t ? (JSON.parse(t) as Record<string, string>) : {};
  }

  spremiPoznateKljuceve(k: Record<string, string>) {
    return this.zapisi('poznati-kljucevi.json', `${JSON.stringify(k, null, 2)}\n`);
  }

  async verzijeSefova(): Promise<Record<string, number>> {
    const t = await this.procitaj('verzije-sefova.json');
    return t ? (JSON.parse(t) as Record<string, number>) : {};
  }

  spremiVerzijeSefova(v: Record<string, number>) {
    return this.zapisi(
      'verzije-sefova.json',
      `${JSON.stringify(v, null, 2)}
`,
    );
  }

  // ---------- rad bez mreže (samo šifrati) ----------

  private async offlineZapisi(ime: string, sadrzaj: object) {
    await mkdir(join(this.put, 'offline'), { recursive: true, mode: 0o700 });
    await this.zapisi(join('offline', ime), `${JSON.stringify(sadrzaj, null, 2)}\n`);
  }

  private async offlineProcitaj<T>(ime: string): Promise<T | undefined> {
    const t = await this.procitaj(join('offline', ime));
    return t ? (JSON.parse(t) as T) : undefined;
  }

  /** Po poslužitelju: isti e-mail na drugom poslužitelju je drugi račun. */
  spremiOfflineRacun(adresa: string, r: OfflineRacun) {
    return this.offlineZapisi('racun.json', { adresa, ...r });
  }

  async offlineRacun(adresa: string): Promise<OfflineRacun | undefined> {
    const r = await this.offlineProcitaj<OfflineRacun & { adresa: string }>('racun.json');
    return r && r.adresa === adresa ? r : undefined;
  }

  spremiOfflineSef(z: OfflineSef) {
    return this.offlineZapisi(`${z.sefId}.json`, z);
  }

  offlineSef(sefId: string) {
    if (!/^[0-9a-f-]{36}$/.test(sefId)) return Promise.resolve(undefined); // ID iz .imora.json ide u putanju
    return this.offlineProcitaj<OfflineSef>(`${sefId}.json`);
  }

  /** Odjava s --zaboravi-uredaj briše i kopije. */
  obrisiOffline() {
    return rm(join(this.put, 'offline'), { recursive: true, force: true });
  }
}

/**
 * Provjereni ključevi u datoteci, odvojeno po računu (kao WebPoznatiKljucevi u pregledniku).
 * Datoteka nije tajna (javni ključevi), ali njezina cjelovitost jest: tko je može mijenjati, može podmetnuti ključ.
 */
export class DatotekaPoznatiKljucevi implements PoznatiKljucevi {
  constructor(
    private readonly mapa: Mapa,
    private readonly vlasnik: () => string | undefined,
  ) {}

  private kljuc(userId: string) {
    return `${this.vlasnik() ?? ''}|${userId}`;
  }

  async dohvati(userId: string) {
    const z = (await this.mapa.poznatiKljucevi())[this.kljuc(userId)];
    return z ? izBase64(z) : undefined;
  }

  async spremi(userId: string, javniKljuc: Uint8Array) {
    const sve = await this.mapa.poznatiKljucevi();
    sve[this.kljuc(userId)] = uBase64(javniKljuc);
    await this.mapa.spremiPoznateKljuceve(sve);
  }
}

/**
 * Najviše viđene verzije sefova u datoteci (ADR-0003, T2). Nisu tajne (broj verzije vidi i poslužitelj),
 * ali je važna cjelovitost: tko smije mijenjati datoteku, može spustiti broj i otvoriti put staroj verziji.
 * Ne briše se ni s --zaboravi-uredaj: zaštita ne smeta, a brisanjem bi se izgubila.
 */
export class DatotekaVerzije implements ZapamceneVerzije {
  constructor(private readonly mapa: Mapa) {}

  async dohvati(sefId: string) {
    return (await this.mapa.verzijeSefova())[sefId];
  }

  async spremi(sefId: string, verzija: number) {
    const sve = await this.mapa.verzijeSefova();
    sve[sefId] = verzija;
    await this.mapa.spremiVerzijeSefova(sve);
  }

  async zaboravi(sefId: string) {
    const sve = await this.mapa.verzijeSefova();
    delete sve[sefId];
    await this.mapa.spremiVerzijeSefova(sve);
  }
}
