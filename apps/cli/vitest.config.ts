import { defineConfig } from 'vitest/config';

// testovi dijele jednu testnu bazu, pa datoteke idu jedna za drugom
export default defineConfig({ test: { fileParallelism: false, testTimeout: 30_000 } });
