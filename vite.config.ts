import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { handleAccount } from './server/accounts';
import { memoryDatabase } from './server/database';
import { handleDuel } from './server/duel';
import { handleFriends } from './server/friends';
import { handleLobby } from './server/lobby';
import { handle, memoryStore } from './server/leaderboard';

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
      // Local play has a leaderboard of its own, which is empty again after a restart.
      name: 'local-leaderboard',
      configureServer(server) {
        const store = memoryStore();
        const database = memoryDatabase();
        const services = {
          '/api/times': (r: Request) => handle(r, store),
          '/api/duel': (r: Request) => handleDuel(r, store),
          '/api/account': (r: Request) => handleAccount(r, database),
          '/api/friends': (r: Request) => handleFriends(r, database),
          '/api/lobby': (r: Request) => handleLobby(r, database),
        };
        for (const [path, answerTo] of Object.entries(services)) server.middlewares.use(path, (request, response) => {
          const parts: Buffer[] = [];
          request.on('data', (part: Buffer) => parts.push(part));
          request.on('end', () => {
            const { method = 'GET', url = '', headers } = request;
            const body = method === 'POST' ? { body: Buffer.concat(parts).toString() } : {};
            const asked = new Request(`http://localhost${path}${url.replace(/^\/(?=\?|$)/, '')}`, { method, headers: { 'x-driver': String(headers['x-driver'] ?? ''), cookie: headers.cookie ?? '' }, ...body });
            void answerTo(asked).then(async (answer) => {
              response.writeHead(answer.status, { 'Content-Type': 'application/json', ...(answer.headers.has('set-cookie') && { 'Set-Cookie': answer.headers.get('set-cookie') ?? '' }) }).end(await answer.text());
            });
          });
        });
      },
    },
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
    chunkSizeWarningLimit: 4500,
    // Libraries rarely change: in files of their own, browsers keep them when the game is updated.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'physics', test: /node_modules[\\/]@dimforge/ },
            { name: 'three', test: /node_modules[\\/]three/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|zustand)[\\/]/ },
          ],
        },
      },
    },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
