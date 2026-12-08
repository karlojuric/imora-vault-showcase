// Čitanje .env datoteke za `imora-vault import` (prijelaz na Imoru: postojeće tajne u sef jednom naredbom).
// Podržava ono što koriste dotenv, Expo, Vite i Supabase CLI: komentare, `export`, navodnike i
// višeredne vrijednosti u dvostrukim navodnicima (npr. PEM ključ ili CA certifikat).

export type ParDotenv = { naziv: string; vrijednost: string; red: number };

const RED = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;

/** Escape nizovi u dvostrukim navodnicima, kao u dotenv: \n, \r, \t, \" i \\. */
const odEscapea = (s: string) =>
  s.replace(/\\([nrt"\\])/g, (_, z: string) => ({ n: '\n', r: '\r', t: '\t' })[z] ?? z);

export const procitajDotenv = (tekst: string): { parovi: ParDotenv[]; greske: string[] } => {
  const redovi = tekst.replace(/^\uFEFF/, '').split(/\r?\n/); // BOM s Windowsa i CRLF
  const parovi: ParDotenv[] = [];
  const greske: string[] = [];
  for (let i = 0; i < redovi.length; i++) {
    const linija = redovi[i] as string;
    if (/^\s*(#|$)/.test(linija)) continue;
    const m = RED.exec(linija);
    if (!m) {
      greske.push(`red ${i + 1}: nije NAZIV=vrijednost`);
      continue;
    }
    const naziv = m[1] as string;
    const pocetak = i + 1;
    let ostatak = m[2] as string;
    let vrijednost: string;

    if (ostatak.startsWith('"')) {
      // dvostruki navodnici: traži zatvarajući " koji nije escapean, i u sljedećim redovima
      let sadrzaj = ostatak.slice(1);
      let kraj = zatvarajuci(sadrzaj);
      while (kraj === -1 && i + 1 < redovi.length) {
        i++;
        sadrzaj += `\n${redovi[i]}`;
        kraj = zatvarajuci(sadrzaj);
      }
      if (kraj === -1) {
        greske.push(`red ${pocetak}: ${naziv} nema zatvarajući navodnik`);
        continue;
      }
      vrijednost = odEscapea(sadrzaj.slice(0, kraj));
    } else if (ostatak.startsWith("'")) {
      // jednostruki navodnici: doslovno, bez escapea
      const kraj = ostatak.indexOf("'", 1);
      if (kraj === -1) {
        greske.push(`red ${pocetak}: ${naziv} nema zatvarajući navodnik`);
        continue;
      }
      vrijednost = ostatak.slice(1, kraj);
    } else {
      // bez navodnika: komentar počinje tek s " #", jer # može biti dio lozinke
      const komentar = ostatak.search(/\s#/);
      if (komentar !== -1) ostatak = ostatak.slice(0, komentar);
      vrijednost = ostatak.trim();
    }
    parovi.push({ naziv, vrijednost, red: pocetak });
  }
  return { parovi, greske };
};

const zatvarajuci = (s: string) => {
  for (let j = 0; j < s.length; j++) {
    if (s[j] === '\\')
      j++; // preskoči escapeani znak (\" ne zatvara)
    else if (s[j] === '"') return j;
  }
  return -1;
};
