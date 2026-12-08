// Greške koje klijent baca, da web i CLI mogu korisniku reći što se dogodilo.

export class GreskaApi extends Error {
  constructor(
    readonly status: number,
    poruka: string,
  ) {
    super(poruka);
    this.name = 'GreskaApi';
  }
}

/** 409 pri spremanju: netko je u međuvremenu spremio noviju verziju sefa (ADR-0003). */
export class Sukob extends GreskaApi {
  constructor() {
    super(409, 'Netko je u međuvremenu spremio noviju verziju sefa. Ponovno učitaj sef.');
    this.name = 'Sukob';
  }
}

/**
 * Poslužitelj je poslao stariju verziju sefa od one koju je ovaj uređaj već vidio (prijetnja T2, ADR-0003).
 * Paket je valjan (stara verzija stvarno je postojala), ali sadržaj može biti zastario, npr. lozinka baze
 * od prije rotacije. Sef se ne otvara.
 */
export class StarijaVerzija extends Error {
  constructor(
    readonly sefId: string,
    readonly dobivena: number,
    readonly zapamcena: number,
  ) {
    super(
      `Poslužitelj je poslao verziju ${dobivena} sefa, a ovaj uređaj je već vidio verziju ${zapamcena}. ` +
        'Sef nije otvoren: moguće je da netko poslužitelju podmeće stariji sadržaj. ' +
        'Ako je administrator Vault vratio iz sigurnosne kopije, potvrdi to s njim izravno.',
    );
    this.name = 'StarijaVerzija';
  }
}

/** Osoba kakvu klijent vidi: javni ključ s poslužitelja i stanje provjere (ADR-0002). */
export type Osoba = {
  userId: string; // heksadecimalno
  email: string;
  javniKljuc: Uint8Array;
  /** isti broj vidi i druga osoba; uspoređuju ga uživo ili telefonom */
  sigurnosniBroj: string;
  /** provjeren: jednak zapamćenom; novi: još nije provjeren; promijenjen: poslužitelj šalje DRUGI ključ od zapamćenog */
  stanje: 'provjeren' | 'novi' | 'promijenjen';
};

/** Radnja traži provjeren ključ osobe, a ključ nije provjeren ili se promijenio. Pozivatelj prikaže sigurnosni broj. */
export class NijeProvjeren extends Error {
  constructor(readonly osoba: Osoba) {
    super(
      osoba.stanje === 'promijenjen'
        ? `Ključ osobe ${osoba.email} promijenio se od zadnje provjere. Usporedite sigurnosni broj ponovno.`
        : `Ključ osobe ${osoba.email} još nije provjeren. Usporedite sigurnosni broj.`,
    );
    this.name = 'NijeProvjeren';
  }
}
