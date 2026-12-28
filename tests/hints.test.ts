import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, rebind } from '../src/input/bindings';
import { hintsFor, SETTINGS_PAGES } from '../src/ui/hints';

describe('key hints', () => {
  it('names the key of each helper', () => {
    const hints = Object.fromEntries(hintsFor(DEFAULT_BINDINGS));
    expect(hints).toMatchObject({ camera: 'C', lights: 'F', wipers: 'T' });
  });

  it('follows the keys the player chose', () => {
    const hints = Object.fromEntries(hintsFor(rebind(DEFAULT_BINDINGS, 'camera', 0, 'KeyP')));
    expect(hints.camera).toBe('P');
  });

  it('leaves out what has no key', () => {
    expect(hintsFor({ ...DEFAULT_BINDINGS, lights: [] }).map(([id]) => id)).not.toContain('lights');
  });
});

describe('settings', () => {
  it('open on the general page, with music next and the controls later', () => {
    expect(SETTINGS_PAGES).toEqual(['general', 'music', 'controls', 'account', 'credits']);
  });
});
