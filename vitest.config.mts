import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts'],
    // macOS AppleDouble files (._*) appear on this external volume
    exclude: ['**/node_modules/**', '**/._*'],
    testTimeout: 60000,
    hookTimeout: 60000,
    // jsdom 27 needs require(esm), which Node < 22.12 only has behind this flag
    execArgv: ['--experimental-require-module'],
  },
});
