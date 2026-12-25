import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const MODELS = 'public/models/';
/** Lets browsers keep a model for good: a changed file gets a new address. */
const hashes = Object.fromEntries(
  readdirSync(MODELS).map((file) => [file, createHash('sha256').update(readFileSync(MODELS + file)).digest('hex').slice(0, 10)]),
);

/** What every visit needs, whatever the car and the stage. Requested before the game's own code has arrived. */
const ALWAYS = ['people.glb', 'scenery.glb', 'camp.glb', 'plants.glb', 'visitors.glb', 'driver.glb', 'marshal.glb', 'yaris_parked.glb', 'i20_parked.glb', 'lancia_parked.glb', 'audi_parked.glb'];

export default defineConfig({
  define: { MODEL_HASHES: JSON.stringify(hashes) },
  plugins: [
    react(),
    {
      name: 'preload-models',
      transformIndexHtml: () =>
        ALWAYS.filter((file) => file in hashes).map((file) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'fetch', crossorigin: '', href: `/models/${file}?v=${hashes[file] ?? ''}` },
          injectTo: 'head' as const,
        })),
    },
  ],
  build: {
    target: 'es2023',
    // Three.js and the Rapier WASM payload are large by nature.
    chunkSizeWarningLimit: 4000,
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
