// Zapamćeni provjereni javni ključevi drugih osoba (ADR-0002, točka 2).
// Klijent ključ s poslužitelja prihvaća samo ako je jednak zapamćenom ili ga je korisnik upravo provjerio sigurnosnim brojem.

export interface PoznatiKljucevi {
  /** Provjereni javni ključ osobe (userId heksadecimalno) ili undefined ako je još nismo provjerili. */
  dohvati(userId: string): Promise<Uint8Array | undefined>;
  spremi(userId: string, javniKljuc: Uint8Array): Promise<void>;
}

/** Za testove i za CLI dok ne dobije datoteku ~/.imora/poznati-kljucevi.json (tjedan 7). */
export class MemorijskiPoznatiKljucevi implements PoznatiKljucevi {
  private readonly kljucevi = new Map<string, Uint8Array>();

  async dohvati(userId: string) {
    return this.kljucevi.get(userId);
  }

  async spremi(userId: string, javniKljuc: Uint8Array) {
    this.kljucevi.set(userId, javniKljuc.slice());
  }
}
