/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// `base` is configurable so the same build can be served from a GitHub Pages
// sub-path (e.g. /geollm-browser/) or from the root during development.
// Cross-origin isolation enables SharedArrayBuffer, hence multithreaded WASM inference.
// 'credentialless' keeps cross-origin CORS resources (OSM tiles, Hugging Face) loadable.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  base: process.env.GEOLLM_BASE ?? './',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        dashboard: resolve(import.meta.dirname, 'dashboard.html'),
      },
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
