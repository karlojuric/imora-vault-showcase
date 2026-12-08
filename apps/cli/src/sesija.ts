// Gdje CLI čuva sesiju između naredbi (ADR-0008): u OS keychainu (Windows Credential Manager, macOS Keychain,
// Linux Secret Service), nikad u datoteci. Sesija sadrži otključani privatni ključ, pa vrijedi koliko i token (1 h).
import type { SpremljenaSesija } from '@imora/klijent';
import { Entry } from '@napi-rs/keyring';

export interface SpremisteSesije {
  procitaj(adresa: string): Promise<SpremljenaSesija | undefined>;
  spremi(adresa: string, s: SpremljenaSesija): Promise<void>;
  obrisi(adresa: string): Promise<void>;
}

const USLUGA = 'imora-vault';

/** Jedan zapis po poslužitelju (račun u keychainu = adresa poslužitelja). */
export class KeychainSesija implements SpremisteSesije {
  async procitaj(adresa: string) {
    const t = new Entry(USLUGA, adresa).getPassword();
    if (!t) return undefined;
    try {
      return JSON.parse(t) as SpremljenaSesija;
    } catch {
      return undefined; // oštećen zapis: kao da ga nema, korisnik se prijavi ponovno
    }
  }

  async spremi(adresa: string, s: SpremljenaSesija) {
    new Entry(USLUGA, adresa).setPassword(JSON.stringify(s));
  }

  async obrisi(adresa: string) {
    try {
      new Entry(USLUGA, adresa).deletePassword();
    } catch {
      // nije ni postojao
    }
  }
}

/** Za testove i za sustave bez keychaina (npr. Linux poslužitelj bez Secret Servicea): lozinka pri svakoj naredbi. */
export class MemorijskaSesija implements SpremisteSesije {
  private readonly sesije = new Map<string, SpremljenaSesija>();

  async procitaj(adresa: string) {
    return this.sesije.get(adresa);
  }

  async spremi(adresa: string, s: SpremljenaSesija) {
    this.sesije.set(adresa, s);
  }

  async obrisi(adresa: string) {
    this.sesije.delete(adresa);
  }
}

/** Keychain ako radi na ovom sustavu, inače memorija (sesija traje samo dok traje naredba). */
export const spremisteZaSustav = (): { spremiste: SpremisteSesije; keychain: boolean } => {
  try {
    const proba = new Entry(USLUGA, '__proba__');
    proba.setPassword('1');
    proba.deletePassword();
    return { spremiste: new KeychainSesija(), keychain: true };
  } catch {
    return { spremiste: new MemorijskaSesija(), keychain: false };
  }
};
