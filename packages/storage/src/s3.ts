// Izvedba pohrane za bilo koju S3-kompatibilnu uslugu: QStorage (Quilibrium) ili lokalni RustFS.
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { NePostoji, type Pohrana } from './pohrana';

export type S3Postavke = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
};

export class S3Pohrana implements Pohrana {
  private readonly klijent: S3Client;
  private readonly bucket: string;

  constructor(p: S3Postavke) {
    this.bucket = p.bucket;
    this.klijent = new S3Client({
      endpoint: p.endpoint,
      region: p.region ?? 'us-east-1', // QStorage nema regija, ali SDK traži vrijednost
      credentials: { accessKeyId: p.accessKeyId, secretAccessKey: p.secretAccessKey },
      forcePathStyle: true, // adresa oblika endpoint/bucket/objekt
      // bez AWS-ovih dodatnih kontrolnih zbrojeva koje S3-kompatibilne pohrane često ne znaju (eksperiment hello vault)
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async spremi(ime: string, bajtovi: Uint8Array): Promise<void> {
    await this.klijent.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: ime,
        Body: bajtovi,
        ContentType: 'application/octet-stream',
      }),
    );
  }

  async dohvati(ime: string): Promise<Uint8Array> {
    try {
      const odg = await this.klijent.send(new GetObjectCommand({ Bucket: this.bucket, Key: ime }));
      if (!odg.Body) throw new NePostoji(ime);
      return await odg.Body.transformToByteArray();
    } catch (e) {
      if (e instanceof NoSuchKey) throw new NePostoji(ime);
      throw e;
    }
  }

  async obrisi(ime: string): Promise<void> {
    try {
      await this.klijent.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: ime }));
    } catch (e) {
      // QStorage za nepostojeći objekt vraća 404 NoSuchKey, a AWS S3 i RustFS 204.
      // Ugovor kaže da brisanje nepostojećeg objekta nije greška (provjereno 4. 12. 2026.).
      if (e instanceof NoSuchKey) return;
      throw e;
    }
  }

  /** Za lokalni razvoj i testove: napravi bucket ako ne postoji. Na QStorageu bucket već postoji. */
  async pripremi(): Promise<void> {
    try {
      await this.klijent.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.klijent.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
  }
}

/** Postavke iz varijabli okružja (.env.example). Isti kod za QStorage i RustFS, mijenja se samo adresa. */
export const postavkeIzOkruzja = (env: NodeJS.ProcessEnv = process.env): S3Postavke => {
  const obavezno = (ime: string): string => {
    const v = env[ime];
    if (!v) throw new Error(`Nedostaje varijabla okružja ${ime}`);
    return v;
  };
  return {
    endpoint: obavezno('S3_ENDPOINT'),
    bucket: obavezno('S3_BUCKET'),
    accessKeyId: obavezno('S3_ACCESS_KEY_ID'),
    secretAccessKey: obavezno('S3_SECRET_ACCESS_KEY'),
    region: env.S3_REGION,
  };
};
