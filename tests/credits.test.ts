import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const assets = readFileSync('docs/ASSETS.md', 'utf8');
const credits = readFileSync('src/ui/Credits.tsx', 'utf8');

it('every model file is listed with its source', () => {
  for (const file of readdirSync('public/models')) expect(assets, file).toContain(file);
});

it('the credits on screen name every model in the asset list', () => {
  const ids = [...assets.matchAll(/sketchfab\.com\/3d-models\/[\w-]*?([0-9a-f]{32})/g)].map((m) => m[1] ?? '');
  expect(ids.length).toBeGreaterThan(25);
  for (const id of ids) expect(credits).toContain(id);
});
