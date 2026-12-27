import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 10_000,
    sequence: { shuffle: true },
    coverage: {
      provider: 'v8',
      include: [
        'src/core/**',
        'src/meko/**',
        'src/agents/**',
        'src/llm/**',
        'src/server/**',
        'src/db/**/*.ts',
        'pipeline/read.ts',
      ],
      // The browser tests start and drive this one.
      exclude: ['src/server/node.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
