// Backup izvan stroja: poslužitelj šifrira javnim ključem, otvara samo vlasnik privatnim.
import sodium from 'libsodium-wrappers-sumo';
import { beforeAll, describe, expect, it } from 'vitest';
import { imenaBackupa, noviParBackupa, otpecati, ZAPECACENI, zapecati } from '../src/alati/backup';

beforeAll(async () => {
  await sodium.ready;
});

const dump = new TextEncoder().encode(
  '-- pg_dump\nINSERT INTO korisnik VALUES (ana@imora.hr);\n'.repeat(50),
);

describe('backup', () => {
  it('zapečati javnim, otvori privatnim; e-mail se ne vidi u paketu', () => {
    const par = noviParBackupa();
    const paket = zapecati(dump, sodium.from_base64(par.javni));
    expect(Buffer.from(paket).includes('ana@imora.hr')).toBe(false);
    expect(otpecati(paket, sodium.from_base64(par.privatni))).toEqual(dump);
  });

  it('tuđi ključ, izmijenjen bajt ili krivi format: greška, ne krivi podaci', () => {
    const par = noviParBackupa();
    const paket = zapecati(dump, sodium.from_base64(par.javni));
    expect(() => otpecati(paket, sodium.from_base64(noviParBackupa().privatni))).toThrow(
      /ne odgovara/,
    );
    const izmijenjen = paket.slice();
    const i = izmijenjen.length - 20;
    izmijenjen[i] = (izmijenjen[i] ?? 0) ^ 1;
    expect(() => otpecati(izmijenjen, sodium.from_base64(par.privatni))).toThrow(/izmijenjen/);
    expect(() => otpecati(dump, sodium.from_base64(par.privatni))).toThrow(/nije backup/);
  });

  it('veličina zapečaćenog ključa odgovara libsodiumu (32 + crypto_box_SEALBYTES)', () => {
    expect(ZAPECACENI).toBe(32 + sodium.crypto_box_SEALBYTES);
  });

  it('svaki backup ima novi ključ: isti sadržaj daje drugačiji paket', () => {
    const javni = sodium.from_base64(noviParBackupa().javni);
    expect(zapecati(dump, javni)).not.toEqual(zapecati(dump, javni));
  });

  it('imena: dan u tjednu, a prvog u mjesecu i mjesečni (najviše 19 objekata)', () => {
    expect(imenaBackupa(new Date('2026-12-05T03:15:00Z'))).toEqual(['backup/dan-6.bin']);
    expect(imenaBackupa(new Date('2027-01-01T03:15:00Z'))).toEqual([
      'backup/dan-5.bin',
      'backup/mjesec-01.bin',
    ]);
  });
});
