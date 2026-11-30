import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', '.next-e2e/**', 'engine/**', 'public/engine/**', 'public/preview-worker.js', 'node_modules/**', 'next-env.d.ts', 'coverage/**']),
  {
    rules: {
      // une interface sans `any` implicite : on type, ou on assume `unknown` + validation
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
]);
