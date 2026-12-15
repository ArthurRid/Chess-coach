import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

// Served from https://<user>.github.io/chess-coach/ on GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: { target: 'es2022', sourcemap: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
