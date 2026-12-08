// Testovi dijeljenja ključa sefa i para ključeva: napadi S2–S4 iz modela prijetnji (ADR-0002).
import { beforeAll, describe, expect, it } from 'vitest';
import {
  generirajParKljuceva,
  init,
  noviKljucSefa,
  otisak,
  otkljucajKljucSefa,
  otkljucajPrivatni,
  provjeriPar,
  sigurnosniBroj,
  zakljucajKljucSefa,
  zakljucajPrivatni,
} from '../src';

beforeAll(init);

describe('dijeljenje (ADR-0002): S2, S3', () => {
  it('Marko otvara ključ sefa koji je zaključala Ana', () => {
    const ana = generirajParKljuceva();
    const marko = generirajParKljuceva();
    const kljuc = noviKljucSefa();
    const paket = zakljucajKljucSefa(kljuc, marko.publicKey, ana.privateKey);
    expect(paket).toHaveLength(73);
    expect(otkljucajKljucSefa(paket, ana.publicKey, marko.privateKey)).toEqual(kljuc);
  });
  it('S3: poslužitelj podmetne svoj ključ sefa → Marko odbija', () => {
    const ana = generirajParKljuceva();
    const marko = generirajParKljuceva();
    const haker = generirajParKljuceva();
    const lazni = zakljucajKljucSefa(noviKljucSefa(), marko.publicKey, haker.privateKey);
    expect(() => otkljucajKljucSefa(lazni, ana.publicKey, marko.privateKey)).toThrow();
  });
  it('S2: podmetnut javni ključ → sigurnosni brojevi se ne poklapaju', () => {
    const anaId = new Uint8Array(16).fill(1);
    const markoId = new Uint8Array(16).fill(2);
    const ana = generirajParKljuceva();
    const marko = generirajParKljuceva();
    const haker = generirajParKljuceva();
    const naMarkovom = sigurnosniBroj(
      otisak(markoId, marko.publicKey),
      otisak(anaId, ana.publicKey),
    );
    const naAninomPravi = sigurnosniBroj(
      otisak(anaId, ana.publicKey),
      otisak(markoId, marko.publicKey),
    );
    const naAninomNapad = sigurnosniBroj(
      otisak(anaId, ana.publicKey),
      otisak(markoId, haker.publicKey),
    );
    expect(naAninomPravi).toBe(naMarkovom);
    expect(naAninomNapad).not.toBe(naMarkovom);
  });
});

describe('par ključeva (S4)', () => {
  it('privatni ključ se otvara samo za isti userId, a par se provjerava', () => {
    const marko = generirajParKljuceva();
    const masterKey = new Uint8Array(32).fill(7);
    const markoId = new Uint8Array(16).fill(2);
    const paket = zakljucajPrivatni(marko.privateKey, masterKey, markoId);
    const privatni = otkljucajPrivatni(paket, masterKey, markoId);
    expect(provjeriPar(privatni, marko.publicKey)).toBe(true);
    expect(provjeriPar(privatni, generirajParKljuceva().publicKey)).toBe(false);
    expect(() => otkljucajPrivatni(paket, masterKey, new Uint8Array(16).fill(3))).toThrow();
  });
});
