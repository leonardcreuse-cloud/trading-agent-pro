import { defineConfig } from 'vitest/config';
import path from 'node:path';

const here = import.meta.dirname;

/** Tests SQL (RLS, quotas, file de rendu) : exigent un vrai Postgres, d'où une configuration à part (`npm run test:db`). */
export default defineConfig({
  resolve: { alias: { '@': path.resolve(here, 'src'), 'server-only': path.resolve(here, 'tests/stubs/server-only.ts') } },
  test: {
    include: ['tests/db/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['tests/db/global-setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
