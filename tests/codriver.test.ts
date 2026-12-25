import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deviceVoice, lineUp } from '../src/audio/codriver';
import { RIVALS } from '../src/game/cup';
import { Chatter, REMARKS, type Remark } from '../src/game/chatter';
import { PaceCaller } from '../src/game/paceCaller';
import { allLines, noteLines, remarkLines } from '../src/ui/crewLines';
import { troubleText } from '../src/ui/notes';
import type { PaceNote } from '../src/world/route';

const LANGUAGES = ['it', 'en'] as const;
const note = (index: number, kind: PaceNote['kind'], grade = 4, long = false): PaceNote => ({ index, kind, grade, long, length: 20 });

describe('what the co-driver says', () => {
  it('links notes that follow each other', () => {
    const lines = noteLines([note(100, 'left', 4), note(125, 'right', 2, true), note(180, 'jump')], 'it');
    expect(lines).toEqual(['sinistra 4', 'subito destra 2, lunga', 'poi attenzione, salto']);
    expect(noteLines([note(100, 'left', 4), note(125, 'right', 2)], 'en')).toEqual(['left 4', 'into right 2']);
  });

  it('has several ways to say each remark, in both languages', () => {
    for (const language of LANGUAGES) {
      for (const remark of REMARKS) {
        const lines = remarkLines(remark, language);
        expect(new Set(lines).size, remark).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('has everything recorded', () => {
    for (const language of LANGUAGES) {
      const index = JSON.parse(readFileSync(`public/voice/${language}.json`, 'utf8')) as Record<string, [number, number]>;
      const lines = allLines(language);
      expect(new Set(lines).size).toBe(lines.length);
      expect(lines.filter((l) => !index[l])).toEqual([]);
      expect(lines).toContain(troubleText({ name: RIVALS[0] ?? '', kind: 'puncture' }, language));
      for (const [at, length] of Object.values(index)) {
        expect(at).toBeGreaterThanOrEqual(0);
        expect(length).toBeGreaterThan(0.15);
        expect(length).toBeLessThan(14);
      }
      expect(existsSync(`public/voice/${language}.mp3`)).toBe(true);
      expect(statSync(`public/voice/${language}.mp3`).size).toBeLessThan(3_500_000);
    }
  });

  it('reads pace notes briskly', () => {
    const index = JSON.parse(readFileSync('public/voice/it.json', 'utf8')) as Record<string, [number, number]>;
    expect(index['sinistra 4']?.[1]).toBeLessThan(1.25);
    expect(index['tornante destro']?.[1]).toBeLessThan(1.5);
  });
});

describe('lineUp', () => {
  const index = { a: [0, 1], b: [1.5, 0.5] } as const;

  it('puts clips one after the other', () => {
    expect(lineUp(['a', 'b'], index)?.map((c) => c.from)).toEqual([0, 1.5]);
    const clips = lineUp(['a', 'b'], index) ?? [];
    expect(clips[1]?.after).toBeGreaterThan(0.95);
    expect(clips[1]?.after).toBeLessThan(1.2);
  });

  it('gives up when a line was never recorded', () => {
    expect(lineUp(['a', 'x'], index)).toBeNull();
  });
});

describe('PaceCaller', () => {
  it('knows how long there is before the next note', () => {
    const caller = new PaceCaller([note(400, 'left')]);
    expect(caller.quietFor(0, 20)).toBeGreaterThan(8);
    expect(caller.quietFor(290, 20)).toBeLessThan(2);
    caller.update(400, 20);
    expect(caller.quietFor(400, 20)).toBe(Infinity);
  });
});

describe('Chatter', () => {
  const run = (c: Chatter, seconds: number, free = true): Remark[] => {
    const out: Remark[] = [];
    for (let t = 0; t < seconds; t += 0.1) {
      const said = c.update(0.1, free);
      if (said) out.push(said);
    }
    return out;
  };

  it('waits for a quiet moment, but not for long', () => {
    const c = new Chatter();
    c.hear('crash');
    expect(run(c, 1, false)).toEqual([]);
    expect(run(c, 1)).toEqual(['crash']);
    c.hear('wheel');
    expect(run(c, 8, false)).toEqual([]);
    expect(run(c, 5)).toEqual([]);
  });

  it('does not talk all the time', () => {
    const c = new Chatter();
    let said = 0;
    for (let i = 0; i < 20; i++) {
      c.hear('crash');
      said += run(c, 1).length;
    }
    expect(said).toBeLessThanOrEqual(2);
  });

  it('puts damage before everything else', () => {
    const c = new Chatter();
    c.hear('crash');
    c.hear('wheel');
    c.hear('drift');
    expect(run(c, 3)).toEqual(['wheel']);
    c.hear('puncture');
    expect(run(c, 6)).toEqual(['puncture']);
  });

  it('cheers for the record only once', () => {
    const c = new Chatter();
    c.hear('record');
    expect(run(c, 2)).toEqual(['record']);
    run(c, 40);
    c.hear('record');
    expect(run(c, 2)).toEqual([]);
  });

  it('does not repeat the same words twice in a row', () => {
    const c = new Chatter();
    const picks = Array.from({ length: 12 }, () => c.pick(['a', 'b', 'c']));
    picks.forEach((p, i) => expect(p).not.toBe(picks[i - 1]));
  });
});

describe('deviceVoice', () => {
  const voice = (lang: string, localService = true): SpeechSynthesisVoice => ({ lang, localService, name: lang, voiceURI: lang, default: false });

  it('never reads Italian with a Spanish voice', () => {
    expect(deviceVoice([voice('es-ES'), voice('en-GB')], 'it')).toBe('none');
  });

  it('prefers a voice on the device', () => {
    expect(deviceVoice([voice('it-IT', false), voice('it-IT')], 'it')).toMatchObject({ localService: true });
  });

  it('leaves the choice to the browser while the list is still empty', () => {
    expect(deviceVoice([], 'it')).toBeNull();
  });
});
