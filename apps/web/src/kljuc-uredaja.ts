// Podaci koji ostaju na ovom uređaju, u IndexedDB-u preglednika:
// - Secret Key (ADR-0001, dokument 1): nikad ne ide poslužitelju; bez lozinke s njim nitko ne može ništa;
// - zapamćeni provjereni javni ključevi drugih osoba (ADR-0002): da poslužitelj ne može kasnije podmetnuti drugi.
import type { PoznatiKljucevi } from '@imora/klijent';

const BAZA = 'imora';
const SECRET_KEY = 'secret-key';
const POZNATI = 'poznati-kljucevi';

const otvori = () =>
  new Promise<IDBDatabase>((ok, ne) => {
    const z = indexedDB.open(BAZA, 2); // verzija 2: dodan spremnik poznatih ključeva
    z.onupgradeneeded = () => {
      for (const s of [SECRET_KEY, POZNATI])
        if (!z.result.objectStoreNames.contains(s)) z.result.createObjectStore(s);
    };
    z.onsuccess = () => ok(z.result);
    z.onerror = () => ne(z.error);
  });

const izvedi = async <T>(
  spremnik: string,
  nacin: IDBTransactionMode,
  radnja: (s: IDBObjectStore) => IDBRequest<T>,
) => {
  const db = await otvori();
  return new Promise<T>((ok, ne) => {
    const z = radnja(db.transaction(spremnik, nacin).objectStore(spremnik));
    z.onsuccess = () => ok(z.result);
    z.onerror = () => ne(z.error);
  }).finally(() => db.close());
};

/** Secret Key za e-mail (jedan preglednik može imati više računa); e-mail bez razmaka i velikih slova, kao na poslužitelju. */
const kljucRacuna = (email: string) => email.trim().toLowerCase();

export const procitajKljucUredaja = (email: string) =>
  izvedi<Uint8Array | undefined>(SECRET_KEY, 'readonly', (s) => s.get(kljucRacuna(email)));

export const spremiKljucUredaja = (email: string, kljuc: Uint8Array) =>
  izvedi(SECRET_KEY, 'readwrite', (s) => s.put(kljuc, kljucRacuna(email)));

/**
 * Provjereni ključevi drugih osoba, odvojeno po računu: što je Ana provjerila u ovom pregledniku,
 * ne vrijedi automatski za Marka ako se on prijavi u istom pregledniku.
 */
export class WebPoznatiKljucevi implements PoznatiKljucevi {
  constructor(private readonly vlasnik: () => string | undefined) {}

  private kljuc(userId: string) {
    return `${this.vlasnik() ?? ''}|${userId}`;
  }

  dohvati(userId: string) {
    return izvedi<Uint8Array | undefined>(POZNATI, 'readonly', (s) => s.get(this.kljuc(userId)));
  }

  async spremi(userId: string, javniKljuc: Uint8Array) {
    await izvedi(POZNATI, 'readwrite', (s) => s.put(javniKljuc, this.kljuc(userId)));
  }
}
