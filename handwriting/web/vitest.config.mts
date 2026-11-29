import { defineConfig } from 'vitest/config';
import path from 'node:path';

const here = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(here, 'src'),
      // `server-only` lève une erreur hors environnement serveur React : inoffensif sous Vitest (Node pur)
      'server-only': path.resolve(here, 'tests/stubs/server-only.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/db/**', 'node_modules/**'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
