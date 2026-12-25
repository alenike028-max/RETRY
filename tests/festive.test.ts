import { expect, it } from 'vitest';
import { isFestive } from '../src/world/festive';

it.each([[11, 7, false], [11, 8, true], [11, 25, true], [0, 1, true], [0, 6, true], [0, 7, false], [6, 25, false]])('decorates from 8 December to 6 January: month %i, day %i', (month, day, wanted) => {
  expect(isFestive(new Date(2026, month, day))).toBe(wanted);
});
