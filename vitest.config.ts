import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 40_000,
    pool: 'forks',
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage',
      include: ['packages/shared/src/**', 'packages/db/src/**', 'apps/bot/src/**'],
      exclude: ['**/*.test.ts', '**/dist/**']
    }
  },
  resolve: {
    alias: {
      '@melo/shared': new URL('./packages/shared/src/index.ts', import.meta.url).pathname,
      '@melo/db': new URL('./packages/db/src/index.ts', import.meta.url).pathname
    }
  }
});
