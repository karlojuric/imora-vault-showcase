// Datoteka .imora.json povezuje direktorij aplikacije sa sefom (kao `git` traži .git, traži se prema gore).
// Sadrži samo ID-eve, ne nazive: naziv sefa je šifriran (E2EE), pa ne smije završiti u gitu kao čitljiv tekst.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';

export const DATOTEKA = '.imora.json';

const VezaProjekta = z.object({
  organizacijaId: z.uuid(),
  projektId: z.uuid(),
  sefId: z.uuid(),
});
export type VezaProjekta = z.infer<typeof VezaProjekta>;

/** Najbliža .imora.json od zadanog direktorija prema korijenu diska. */
export const nadjiVezu = async (
  od: string,
): Promise<{ put: string; veza: VezaProjekta } | undefined> => {
  let dir = od;
  for (;;) {
    const put = join(dir, DATOTEKA);
    try {
      return { put, veza: VezaProjekta.parse(JSON.parse(await readFile(put, 'utf8'))) };
    } catch (g) {
      if ((g as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`${put} nije ispravna`);
    }
    const gore = dirname(dir);
    if (gore === dir) return undefined;
    dir = gore;
  }
};

export const zapisiVezu = (dir: string, veza: VezaProjekta) =>
  writeFile(join(dir, DATOTEKA), `${JSON.stringify(veza, null, 2)}\n`);
