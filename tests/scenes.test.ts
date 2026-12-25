import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { challengeOf } from '../src/game/event';
import { CARS } from '../src/game/cars';
import { CUPS, legsOf, newCup } from '../src/game/cup';
import { ARENAS } from '../src/game/knockout';
import { LEVELS } from '../src/game/legs';
import { sceneOf } from '../src/ui/scenes';
import { stageById } from '../src/world/customStage';
import { OPEN_WORLD, STAGES, type StageSpec } from '../src/world/stages';

const pictured = (spec: StageSpec): boolean => existsSync(`public/scenes/${sceneOf(spec)}.webp`);

describe('pictures in the menus', () => {
  it('has a portrait of every car', () => {
    for (const { id } of CARS) expect(existsSync(`public/scenes/car-${id}.webp`), id).toBe(true);
  });
  it('has one for every stage in the list', () => {
    for (const spec of [...STAGES, OPEN_WORLD]) expect(pictured(spec), spec.id).toBe(true);
  });
  it.each(ARENAS.map((a) => [a.name, a] as const))('has one of %s', (_, arena) => {
    expect(pictured(arena)).toBe(true);
  });
  it('has one for every stage that a championship or a daily challenge may draw', () => {
    for (let seed = 1; seed < 60; seed++) {
      for (const cup of CUPS) for (const level of LEVELS) for (const leg of legsOf(newCup(cup.id, 'yfour', seed, level))) expect(pictured(stageById(leg.stage)), leg.stage).toBe(true);
      expect(pictured(challengeOf(new Date(Date.UTC(2026, 11, seed)).toISOString().slice(0, 10)).spec)).toBe(true);
    }
  });
});
