// Sheme odbijaju krivu duljinu i neispravan base64, a e-mail svode na mala slova.
import { describe, expect, it } from 'vitest';
import { izBase64, PrijavaZahtjev, RegistracijaZahtjev, uBase64 } from '../src';

const b = (n: number) => uBase64(new Uint8Array(n).fill(7));

describe('sheme prijave', () => {
  it('base64 radi u oba smjera', () => {
    const x = crypto.getRandomValues(new Uint8Array(73));
    expect(izBase64(uBase64(x))).toEqual(x);
  });
  it('ispravna registracija prolazi i daje Uint8Array', () => {
    const r = RegistracijaZahtjev.parse({
      email: 'Ana@Imora.hr',
      userId: b(16),
      sol: b(16),
      authKey: b(32),
      javniKljuc: b(32),
      zakljucaniPrivatni: b(73),
    });
    expect(r.email).toBe('ana@imora.hr');
    expect(r.authKey).toBeInstanceOf(Uint8Array);
    expect(r.authKey).toHaveLength(32);
  });
  it('kriva duljina ključa se odbija', () => {
    expect(() => PrijavaZahtjev.parse({ email: 'ana@imora.hr', authKey: b(31) })).toThrow();
  });
  it('neispravan base64 i e-mail se odbijaju', () => {
    expect(() => PrijavaZahtjev.parse({ email: 'ana@imora.hr', authKey: '%%%' })).toThrow();
    expect(() => PrijavaZahtjev.parse({ email: 'nije-email', authKey: b(32) })).toThrow();
  });
});
