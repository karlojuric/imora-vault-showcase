import { defineConfig } from 'vitest/config';

// jedan dugi test: Argon2id u pregledniku, build weba i dvije osobe traju desetak sekundi
export default defineConfig({ test: { testTimeout: 180_000, hookTimeout: 120_000 } });
