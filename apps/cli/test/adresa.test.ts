// Pretvorba upisane adrese u adresu API-ja (adresa.ts): ono što ljudi stvarno upišu pri prvoj prijavi.
import { describe, expect, it } from 'vitest';
import { normalizirajAdresu, porukaNedostupan } from '../src/adresa';

describe('normalizirajAdresu', () => {
  it.each([
    ['vault.example.com', 'https://vault.example.com/api'],
    ['  https://vault.example.com/  ', 'https://vault.example.com/api'],
    ['https://vault.example.com/api/', 'https://vault.example.com/api'],
    ['localhost:3000', 'http://localhost:3000'],
    ['http://127.0.0.1:3000/', 'http://127.0.0.1:3000'],
    ['https://vault.firma.hr/api', 'https://vault.firma.hr/api'],
  ])('%s → %s', (upisano, ocekivano) => {
    expect(normalizirajAdresu(upisano)).toBe(ocekivano);
  });

  it('prazna ili neispravna adresa je greška s porukom', () => {
    expect(() => normalizirajAdresu('  ')).toThrow(/prazna/);
    expect(() => normalizirajAdresu('http://')).toThrow(/Neispravna/);
  });

  it('poruka za nedostupan poslužitelj predlaže Imorin poslužitelj samo kad nije već taj', () => {
    expect(porukaNedostupan('http://localhost:3000')).toMatch(
      /--adresa https:\/\/vault.example.com\/api/,
    );
    expect(porukaNedostupan('https://vault.example.com/api')).not.toMatch(/--adresa/);
  });
});
