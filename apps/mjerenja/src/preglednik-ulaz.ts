// Ulaz za paket koji se učitava u Chrome: isti kod paketa crypto kao u web aplikaciji (ondje u Web Workeru).
import { deriveKeys, generateSecretKey, generirajSol, init } from '@imora/crypto';

declare global {
  interface Window {
    mjeriKdf: (n: number) => Promise<number[]>;
  }
}

window.mjeriKdf = async (n) => {
  await init();
  const sol = generirajSol();
  const sk = generateSecretKey();
  deriveKeys('zagrijavanje', sol, sk);
  const vremena: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    deriveKeys('lozinka-za-mjerenje-1', sol, sk);
    vremena.push(performance.now() - t0);
  }
  return vremena;
};
