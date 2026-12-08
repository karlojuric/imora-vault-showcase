// Izvedba pohrane u memoriji, za testove poslužitelja bez Dockera.
import { NePostoji, type Pohrana } from './pohrana';

export class MemorijskaPohrana implements Pohrana {
  readonly objekti = new Map<string, Uint8Array>();

  async spremi(ime: string, bajtovi: Uint8Array): Promise<void> {
    this.objekti.set(ime, bajtovi.slice()); // kopija, da kasnija izmjena niza ne mijenja spremljeno
  }

  async dohvati(ime: string): Promise<Uint8Array> {
    const b = this.objekti.get(ime);
    if (!b) throw new NePostoji(ime);
    return b.slice();
  }

  async obrisi(ime: string): Promise<void> {
    this.objekti.delete(ime);
  }
}
