// Mjerenja moraju biti točna prije nego što uđu u rad: statistika i formula veličine paketa.
import { init } from '@imora/crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { opisPosluzitelja } from '../src/pohrana';
import { mjeri, percentil, sazmi } from '../src/statistika';
import { BLOK, izmjeriVelicine, ocekivaniPaket, ZAGLAVLJE } from '../src/velicina';

beforeAll(init);

describe('statistika', () => {
  it('medijan i p95 su izmjerene vrijednosti (najbliži rang), neovisno o redoslijedu', () => {
    const v = [9, 1, 5, 3, 7, 2, 8, 4, 6, 10];
    expect(sazmi(v)).toEqual({ n: 10, min: 1, medijan: 5, p95: 10, max: 10 });
    expect(percentil([1, 2, 3, 4], 50)).toBe(2);
    expect(percentil([42], 95)).toBe(42);
    expect(() => percentil([], 50)).toThrow();
  });

  it('zagrijavanje se ne broji', async () => {
    const pozivi: number[] = [];
    const s = await mjeri(3, (i) => pozivi.push(i), 2);
    expect(pozivi).toEqual([-1, -2, 0, 1, 2]);
    expect(s.n).toBe(3);
  });
});

describe('veličina šifrata', () => {
  it('paket = 41 B zaglavlja + JSON nadopunjen na višekratnik od 1 KiB (barem 1 B nadopune)', () => {
    expect(ocekivaniPaket(0)).toBe(ZAGLAVLJE + BLOK);
    expect(ocekivaniPaket(1023)).toBe(ZAGLAVLJE + BLOK);
    expect(ocekivaniPaket(1024)).toBe(ZAGLAVLJE + 2 * BLOK); // točno 1 KiB ipak treba bajt nadopune
    for (const r of izmjeriVelicine([0, 1, 10, 50])) expect(r.paket).toBe(r.ocekivano);
  });

  it('sef s 0 i s 5 tajni izvana izgledaju isto (ADR-0006)', () => {
    const [prazan, pet] = izmjeriVelicine([0, 5]);
    expect(prazan?.paket).toBe(pet?.paket);
  });
});

describe('naziv poslužitelja u rezultatima', () => {
  it('R2: ID računa se skriva, ostali poslužitelji ostaju kakvi jesu', () => {
    const id = '0123456789abcdef0123456789abcdef';
    expect(opisPosluzitelja(`https://${id}.r2.cloudflarestorage.com`)).toBe(
      '<račun>.r2.cloudflarestorage.com',
    );
    expect(opisPosluzitelja(`https://${id}.eu.r2.cloudflarestorage.com/`)).toBe(
      '<račun>.eu.r2.cloudflarestorage.com',
    );
    expect(opisPosluzitelja('https://qstorage.quilibrium.com')).toBe('qstorage.quilibrium.com');
    expect(opisPosluzitelja('http://localhost:9000')).toBe('localhost:9000');
  });
});
