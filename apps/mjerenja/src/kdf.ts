// Koliko traje izvođenje ključeva iz lozinke (Argon2id, parametri INTERACTIVE: 2 prolaza, 64 MiB).
// ADR-0004 traži ovo mjerenje: parametri su fiksni u kodu, pa moraju biti podnošljivi na slabijem računalu,
// a dovoljno skupi napadaču. Svaki pokušaj pogađanja lozinke košta napadača isto toliko vremena i memorije.
import { deriveKeys, generateSecretKey, generirajSol, init } from '@imora/crypto';
import { mjeri } from './statistika';

export const mjeriKdfNode = async (n = 10) => {
  await init();
  const sol = generirajSol();
  const sk = generateSecretKey();
  return mjeri(n, () => deriveKeys('lozinka-za-mjerenje-1', sol, sk));
};
