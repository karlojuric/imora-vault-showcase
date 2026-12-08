// Testovi poslužitelja dijele jednu testnu bazu i prazne je prije svakog testa, pa datoteke idu jedna za drugom.
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { fileParallelism: false } });
