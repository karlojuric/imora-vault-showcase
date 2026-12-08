// Zapis servisnog tokena (ADR-0009): iz jednog niza znakova isti ključevi, a krivi zapis jasna greška.
import sodium from 'libsodium-wrappers-sumo';
import { beforeAll, describe, expect, it } from 'vitest';
import { generirajParKljuceva, init, noviServisniToken, procitajServisniToken } from '../src';

beforeAll(async () => {
  await init();
});

describe('servisni token', () => {
  it('zapis → isti id, ključevi i javni ključ administratora; tajna za prijavu nije privatni ključ', () => {
    const admin = generirajParKljuceva();
    const { zapis, token } = noviServisniToken(admin.publicKey);
    expect(zapis).toMatch(/^imora_st_[A-Za-z0-9_-]{107}$/);
    const p = procitajServisniToken(`  ${zapis}\n`); // razmaci iz kopiranja ne smetaju
    expect(p.id).toBe(token.id);
    expect(p.javni).toEqual(token.javni);
    expect(p.hashTajne).toEqual(token.hashTajne);
    expect(p.javniAdministratora).toEqual(admin.publicKey);
    // odvojeni konteksti: ono što ide poslužitelju ne otkriva privatni ključ
    expect(sodium.memcmp(p.tajna, p.privatni)).toBe(false);
    expect(sodium.crypto_scalarmult_base(p.privatni)).toEqual(p.javni);
  });

  it('krivi prefiks, skraćen ili oštećen zapis: greška, ne pogrešni ključevi', () => {
    const { zapis } = noviServisniToken(generirajParKljuceva().publicKey);
    expect(() => procitajServisniToken(zapis.slice(9))).toThrow(/počinje s imora_st_/);
    expect(() => procitajServisniToken(zapis.slice(0, -3))).toThrow(/nepotpun/); // 104 znaka = 78 B: ispravan base64, ali prekratko
    expect(() => procitajServisniToken(`${zapis.slice(0, -1)}+`)).toThrow(/oštećen/);
  });
});
