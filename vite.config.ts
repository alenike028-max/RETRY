import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2023',
    // Three.js and the Rapier WASM payload are large by nature.
    chunkSizeWarningLimit: 4000,
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
