// Zapečaćena kutija (za GitHub Actions tajne): otvara je samo vlasnik privatnog ključa, i nikad dvaput isto.
import sodium from 'libsodium-wrappers-sumo';
import { beforeAll, describe, expect, it } from 'vitest';
import { generirajParKljuceva, init, zapecati } from '../src';

beforeAll(async () => {
  await init();
});

describe('zapečaćena kutija', () => {
  it('primatelj otvori; drugi ključ ili izmijenjen bajt ne; isti tekst daje različit šifrat', () => {
    const repo = generirajParKljuceva();
    const poruka = sodium.from_string('KANARINAC');
    const s = zapecati(poruka, repo.publicKey);
    expect(s.length).toBe(poruka.length + sodium.crypto_box_SEALBYTES); // 32 B jednokratni javni + 16 B MAC
    expect(sodium.crypto_box_seal_open(s, repo.publicKey, repo.privateKey)).toEqual(poruka);
    const drugi = generirajParKljuceva();
    expect(() => sodium.crypto_box_seal_open(s, drugi.publicKey, drugi.privateKey)).toThrow();
    const izmijenjen = s.slice();
    izmijenjen[40] = (izmijenjen[40] ?? 0) ^ 1;
    expect(() =>
      sodium.crypto_box_seal_open(izmijenjen, repo.publicKey, repo.privateKey),
    ).toThrow();
    expect(zapecati(poruka, repo.publicKey)).not.toEqual(s);
  });
});
