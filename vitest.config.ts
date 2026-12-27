import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 10_000,
    sequence: { shuffle: true },
    coverage: {
      provider: 'v8',
      include: ['src/core/**', 'src/meko/**', 'src/agents/**', 'src/llm/**', 'src/server/**', 'pipeline/read.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 90, branches: 80 },
    },
  },
});
