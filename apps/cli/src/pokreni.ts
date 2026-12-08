// Pokretanje aplikacije s tajnama u varijablama okružja (FZ08, ADR-0008): tajne idu u okružje podprocesa,
// ne u datoteku, ne u naredbeni redak (koji vide drugi procesi, npr. `ps`) i ne u okružje roditelja.
import { constants } from 'node:os';
import { spawn } from 'cross-spawn';

/** Ime varijable okružja koje prihvaćaju sve ljuske (POSIX): slovo ili _, zatim slova, znamenke, _. */
export const IME_VARIJABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Pokrene naredbu i vrati njezin izlazni kod. cross-spawn jer na Windowsima `npm`, `pnpm` i sl. nisu .exe
 * nego .cmd, koje Node bez ljuske ne pokreće; ljusku ne koristimo da argumenti ne bi bili tumačeni.
 */
export const pokreni = (naredba: string[], env: NodeJS.ProcessEnv, cwd: string) =>
  new Promise<number>((ok, ne) => {
    const [program, ...argumenti] = naredba;
    if (!program) return ne(new Error('Navedi naredbu, npr. imora-vault run -- npm start'));
    const dijete = spawn(program, argumenti, { env, cwd, stdio: 'inherit' });

    // Ctrl+C terminal šalje cijeloj grupi procesa, pa ga dijete već dobiva: roditelj samo ne smije umrijeti prije njega.
    const naPrekid = () => {};
    const naGasenje = () => dijete.kill('SIGTERM');
    process.on('SIGINT', naPrekid);
    process.on('SIGTERM', naGasenje);
    const pocisti = () => {
      process.off('SIGINT', naPrekid);
      process.off('SIGTERM', naGasenje);
    };

    dijete.on('error', (g: NodeJS.ErrnoException) => {
      pocisti();
      ne(g.code === 'ENOENT' ? new Error(`Naredba nije pronađena: ${program}`) : g);
    });
    dijete.on('exit', (kod: number | null, signal: NodeJS.Signals | null) => {
      pocisti();
      // kao ljuska: ugašen signalom → 128 + broj signala
      ok(kod ?? (signal ? 128 + (constants.signals[signal] ?? 0) : 1));
    });
  });
