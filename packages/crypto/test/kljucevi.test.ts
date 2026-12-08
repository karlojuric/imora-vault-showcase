// Testovi izvođenja ključeva (ADR-0001) i pomoćnih funkcija poslužitelja.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  deriveKeys,
  generateSecretKey,
  generirajSol,
  hashAuthKey,
  init,
  laznaSol,
  provjeriAuthKey,
} from '../src';

beforeAll(init);

describe('ključevi (ADR-0001)', () => {
  it('drugi Secret Key → drugi authKey i masterKey', () => {
    const sol = generirajSol();
    const a = deriveKeys('Marko123', sol, generateSecretKey());
    const b = deriveKeys('Marko123', sol, generateSecretKey());
    expect(a.authKey).not.toEqual(b.authKey);
    expect(a.masterKey).not.toEqual(b.masterKey);
  });
  it('isti ulazi → isti ključevi; authKey ≠ masterKey', () => {
    const sol = generirajSol();
    const sk = generateSecretKey();
    const a = deriveKeys('Marko123', sol, sk);
    const b = deriveKeys('Marko123', sol, sk);
    expect(a).toEqual(b);
    expect(a.authKey).not.toEqual(a.masterKey);
    expect(a.authKey).toHaveLength(32);
  });
  it('poslužitelj prepoznaje authKey samo po hashu', () => {
    const { authKey } = deriveKeys('Marko123', generirajSol(), generateSecretKey());
    const hash = hashAuthKey(authKey);
    expect(provjeriAuthKey(authKey, hash)).toBe(true);
    expect(provjeriAuthKey(new Uint8Array(32), hash)).toBe(false);
  });
});

describe('poslužitelj', () => {
  it('lažna sol je stalna za isti e-mail, a drugačija za drugi', () => {
    const tajna = new Uint8Array(32).fill(9);
    expect(laznaSol('direktor@imora.hr', tajna)).toEqual(laznaSol('direktor@imora.hr', tajna));
    expect(laznaSol('direktor@imora.hr', tajna)).not.toEqual(laznaSol('ana@imora.hr', tajna));
  });
});
