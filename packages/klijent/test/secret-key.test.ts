// Zapis Secret Keya: čitljiv za ljude, otporan na razmake i velika slova, a pogrešan unos se odbija.
import { describe, expect, it } from 'vitest';
import { procitajSecretKey, zapisiSecretKey } from '../src';

describe('zapis Secret Keya', () => {
  it('radi u oba smjera i ima 8 skupina', () => {
    const k = crypto.getRandomValues(new Uint8Array(32));
    const z = zapisiSecretKey(k);
    expect(z).toMatch(/^IMORA(-[0-9a-f]{8}){8}$/);
    expect(procitajSecretKey(z)).toEqual(k);
    expect(procitajSecretKey(` ${z.toUpperCase().replaceAll('-', ' ')} `)).toEqual(k);
  });
  it('kriva duljina ili znakovi se odbijaju', () => {
    expect(() => procitajSecretKey('IMORA-1234')).toThrow();
    expect(() => procitajSecretKey(`IMORA-${'z'.repeat(64)}`)).toThrow();
  });
});
