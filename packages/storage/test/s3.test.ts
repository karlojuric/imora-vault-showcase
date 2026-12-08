// Ugovor pohrane i test kanarinca na stvarnom S3: lokalni RustFS (docker compose, CI) ili QStorage preko varijabli okružja.
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import {
  decryptVault,
  encryptVault,
  init,
  nasumicnoImeObjekta,
  noviKljucSefa,
} from '@imora/crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { S3Pohrana, type S3Postavke } from '../src';
import { testirajUgovor } from './ugovor';

// Zadane vrijednosti su lokalne razvojne (.env.example), nikad pravi ključevi.
const postavke: S3Postavke = {
  endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
  bucket: process.env.S3_BUCKET_TEST ?? 'imora-test',
  accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'imora',
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'imora-lokalno',
};

const dostupno = await fetch(postavke.endpoint).then(
  () => true,
  () => false,
);
if (!dostupno && process.env.CI) throw new Error(`S3 nije dostupan na ${postavke.endpoint}`);

describe.skipIf(!dostupno)('S3', () => {
  const pohrana = new S3Pohrana(postavke);

  beforeAll(async () => {
    await init();
    await pohrana.pripremi();
  });

  testirajUgovor('S3', () => pohrana);

  it('kanarinac: u bucketu je samo šifrat, a sef se vraća netaknut', async () => {
    const sadrzaj = {
      stavke: [
        {
          naziv: 'DATABASE_URL',
          vrijednost: 'postgres://gym:KANARINAC-7f3a@db/gym',
          izmijenjeno: '2026-12-04',
        },
      ],
    };
    const kljuc = noviKljucSefa();
    const k = { vaultId: 's7', verzija: 1 };
    const ime = nasumicnoImeObjekta();

    await pohrana.spremi(ime, encryptVault(sadrzaj, kljuc, k));

    // pretraži sve što je stvarno u bucketu, bajt po bajt
    const s3 = new S3Client({
      endpoint: postavke.endpoint,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: { accessKeyId: postavke.accessKeyId, secretAccessKey: postavke.secretAccessKey },
    });
    const popis = await s3.send(new ListObjectsV2Command({ Bucket: postavke.bucket }));
    for (const o of popis.Contents ?? []) {
      const b = Buffer.from(await pohrana.dohvati(o.Key ?? ''));
      expect(b.includes('KANARINAC')).toBe(false);
      expect(b.includes('DATABASE_URL')).toBe(false);
    }
    expect(ime).not.toContain('DATABASE');

    expect(decryptVault(await pohrana.dohvati(ime), kljuc, k)).toEqual(sadrzaj);
    await pohrana.obrisi(ime);
  });
});
