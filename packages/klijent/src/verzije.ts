// Najviša verzija svakog sefa koju je ovaj uređaj vidio, da zlonamjerni poslužitelj ne može tiho vratiti
// stariju, ali valjanu verziju (prijetnja T2, ADR-0003). AD veže paket uz ID sefa i verziju, pa poslužitelj
// ne može staru verziju predstaviti kao novu; može je ipak poslati POD STARIM BROJEM. To otkriva samo klijent
// koji pamti koji je broj već vidio.

export interface ZapamceneVerzije {
  /** Najviša viđena verzija sefa ili undefined ako ga ovaj uređaj još nije otvorio. */
  dohvati(sefId: string): Promise<number | undefined>;
  spremi(sefId: string, verzija: number): Promise<void>;
  /** Svjesno prihvaćanje starije verzije (npr. Vault vraćen iz sigurnosne kopije). */
  zaboravi(sefId: string): Promise<void>;
}

/** Testovi i web: pamti dok traje sesija. CLI ima datoteku ~/.imora/verzije-sefova.json. */
export class MemorijskeVerzije implements ZapamceneVerzije {
  private readonly verzije = new Map<string, number>();

  async dohvati(sefId: string) {
    return this.verzije.get(sefId);
  }

  async spremi(sefId: string, verzija: number) {
    this.verzije.set(sefId, verzija);
  }

  async zaboravi(sefId: string) {
    this.verzije.delete(sefId);
  }
}
