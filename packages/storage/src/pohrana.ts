// Sučelje za pohranu šifrata: poslužitelj zna samo spremi, dohvati i obrisi, ne i gdje su bajtovi (ADR-0005).

export interface Pohrana {
  /** Sprema bajtove pod zadanim imenom. Postojeći objekt istog imena se prepisuje. */
  spremi(ime: string, bajtovi: Uint8Array): Promise<void>;
  /** Vraća bajtove ili baca NePostoji. */
  dohvati(ime: string): Promise<Uint8Array>;
  /** Briše objekt. Brisanje nepostojećeg objekta nije greška. */
  obrisi(ime: string): Promise<void>;
}

export class NePostoji extends Error {
  constructor(ime: string) {
    super(`Objekt ne postoji: ${ime}`);
    this.name = 'NePostoji';
  }
}
