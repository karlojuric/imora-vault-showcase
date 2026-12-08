// Testovi šifriranja sefa: napadi T1–T4 iz modela prijetnji moraju baciti grešku (ADR-0003, ADR-0004).
import { beforeAll, describe, expect, it } from 'vitest';
import {
  decryptVault,
  encryptVault,
  init,
  noviKljucSefa,
  otkljucajNaziv,
  zakljucajNaziv,
} from '../src';

beforeAll(init);

const pokvariBajt = (p: Uint8Array, i: number) => {
  p[i] = (p[i] ?? 0) ^ 1;
};

describe('sef (ADR-0003): T1, T2, T3', () => {
  const sadrzaj = {
    stavke: [
      {
        naziv: 'DATABASE_URL',
        vrijednost: 'postgres://gym:KANARINAC-7f3a@db/gym',
        izmijenjeno: '2026-12-04',
      },
    ],
  };
  const k = { vaultId: 's7', verzija: 7 };
  it('ispravno se otvara, a paket ima 1 + 24 + 1024 + 16 B', () => {
    const kljuc = noviKljucSefa();
    const paket = encryptVault(sadrzaj, kljuc, k);
    expect(paket).toHaveLength(1065);
    expect(decryptVault(paket, kljuc, k)).toEqual(sadrzaj);
  });
  it('kanarinac se ne vidi u paketu', () => {
    const paket = encryptVault(sadrzaj, noviKljucSefa(), k);
    expect(Buffer.from(paket).includes('KANARINAC')).toBe(false);
  });
  it('T1: izmijenjen bajt → greška', () => {
    const kljuc = noviKljucSefa();
    const paket = encryptVault(sadrzaj, kljuc, k);
    pokvariBajt(paket, 40);
    expect(() => decryptVault(paket, kljuc, k)).toThrow();
  });
  it('T3: paket drugog sefa → greška', () => {
    const kljuc = noviKljucSefa();
    const paket = encryptVault(sadrzaj, kljuc, k);
    expect(() => decryptVault(paket, kljuc, { vaultId: 'test', verzija: 7 })).toThrow();
  });
  it('T2: paket verzije 6 predstavljen kao 7 → greška', () => {
    const kljuc = noviKljucSefa();
    const paket = encryptVault(sadrzaj, kljuc, { vaultId: 's7', verzija: 6 });
    expect(() => decryptVault(paket, kljuc, k)).toThrow();
  });
  it('T4: nepoznata verzija formata → greška', () => {
    const kljuc = noviKljucSefa();
    const paket = encryptVault(sadrzaj, kljuc, k);
    paket[0] = 0;
    expect(() => decryptVault(paket, kljuc, k)).toThrow('Nepoznata verzija formata');
  });
  it('naziv sefa se otvara samo uz isti ID sefa', () => {
    const kljuc = noviKljucSefa();
    const paket = zakljucajNaziv('Produkcija', kljuc, 's7');
    expect(otkljucajNaziv(paket, kljuc, 's7')).toBe('Produkcija');
    expect(() => otkljucajNaziv(paket, kljuc, 'test')).toThrow();
  });
});
