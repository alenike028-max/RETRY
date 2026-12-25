import { describe, expect, it } from 'vitest';
import { detectLanguage, STRINGS } from '../src/ui/i18n';
import { formatLength, gearLabel, revFraction, speedKmh } from '../src/ui/format';

describe('hud formatting', () => {
  it('labels reverse, neutral and forward gears', () => {
    expect([-1, 0, 3].map(gearLabel)).toEqual(['R', 'N', '3']);
  });

  it('shows whole positive km/h, also in reverse', () => {
    expect(speedKmh(27.78)).toBe(100);
    expect(speedKmh(-5)).toBe(18);
    expect(Object.is(speedKmh(-0.01), 0)).toBe(true);
  });

  it('keeps the rev bar in range', () => {
    expect(revFraction(0)).toBe(0);
    expect(revFraction(7600)).toBe(1);
    expect(revFraction(9000)).toBe(1);
  });
});

describe('languages', () => {
  it('has text for everything in both languages', () => {
    const values = (o: object): unknown[] => Object.values(o).flatMap((v) => (typeof v === 'object' && v ? values(v) : [v]));
    for (const lang of ['it', 'en'] as const) {
      expect(values(STRINGS[lang]).every((v) => typeof v === 'string' && v.length > 0)).toBe(true);
    }
  });

  it('uses Italian for Italian browsers and English otherwise', () => {
    expect(detectLanguage('it-IT')).toBe('it');
    expect(detectLanguage('en-GB')).toBe('en');
    expect(detectLanguage('de')).toBe('en');
  });
});

it('shows song lengths in minutes and seconds', () => {
  expect([0, 7.9, 187, 3600].map(formatLength)).toEqual(['0:00', '0:07', '3:07', '60:00']);
});
