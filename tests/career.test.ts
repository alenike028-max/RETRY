import { describe, expect, it } from 'vitest';
import { bestJobs, CUPS, type CupState, finishStage, jobsFor, mended, mishapOf, newCup, parseCup, prizeOf, repair, SERVICE_MINUTES, standings, startStage } from '../src/game/cup';
import { buyUpgrade, fitted, priceOf, rewardFor } from '../src/game/economy';
import { parTime } from '../src/game/pace';
import { MAX_LEVEL, STOCK_SETUP, UPGRADES } from '../src/game/cars';
import { Damage } from '../src/physics/damage';
import { defaultProfile, parseProfile } from '../src/state/profile';
import { STAGES } from '../src/world/stages';

const [cup] = CUPS;
if (!cup) throw new Error('No cups');
const fresh = (): CupState => newCup(cup.id, 'yfour', 7);
const clean = new Damage().save();

describe('damage that lasts', () => {
  it('comes back the same after saving', () => {
    const damage = new Damage();
    damage.apply({ dv: { x: -3, y: 0, z: -14 }, point: { x: 0.8, y: 0, z: 1.8 } });
    const again = new Damage(1, damage.save());
    expect(again.save()).toEqual(damage.save());
    expect(again.power).toBe(damage.power);
    expect(again.total).toBeCloseTo(damage.total);
  });
  it('does not announce the same broken part twice', () => {
    const hit = { dv: { x: 0, y: 0, z: -13 }, point: { x: 0, y: 0, z: 1.9 } };
    const damage = new Damage();
    expect(damage.apply(hit)).toContain('lights');
    expect(new Damage(1, damage.save()).apply(hit)).not.toContain('lights');
  });
});

describe('expected stage times', () => {
  it.each(STAGES.map((s) => [s.id, s] as const))('is what a good driver needs on %s', (_, spec) => {
    const speed = (spec.length / parTime(spec, spec.weather)) * 3.6;
    expect(speed).toBeGreaterThan(50);
    expect(speed).toBeLessThan(95);
  });
  it('is slower on wet and snowy roads', () => {
    const [spec] = STAGES;
    if (!spec) throw new Error();
    expect(parTime(spec, 'rain')).toBeGreaterThan(parTime(spec, 'sun'));
    expect(parTime(spec, 'snow')).toBeGreaterThan(parTime(spec, 'rain'));
  });
});

describe('cups', () => {
  it('only visit stages that exist', () => {
    for (const c of CUPS) for (const s of c.stages) expect(STAGES.map((x) => x.id)).toContain(s.stage);
  });

  it('adds up the times of every stage', () => {
    let state = finishStage(startStage(fresh()), 200, clean);
    state = finishStage(startStage(state), 300, clean);
    const table = standings(state);
    expect(table.find((r) => r.me)?.time).toBe(500);
    expect(table).toHaveLength(8);
    expect(table.map((r) => r.time)).toEqual(table.map((r) => r.time).sort((a, b) => a - b));
  });

  it('can be won by a fast driver and lost by a slow one', () => {
    const drive = (pace: number): number => {
      let state = fresh();
      for (const s of cup.stages) {
        const spec = STAGES.find((x) => x.id === s.stage);
        if (spec) state = finishStage(startStage(state), parTime(spec, s.weather) * pace, clean);
      }
      return standings(state).findIndex((r) => r.me) + 1;
    };
    expect(drive(1)).toBe(1);
    expect(drive(1.6)).toBe(8);
    expect(drive(1.2)).toBeGreaterThan(1);
    expect(drive(1.2)).toBeLessThan(8);
  });

  it('gives rivals the same times however often the table is shown', () => {
    const state = finishStage(startStage(fresh()), 200, clean);
    expect(standings(state)).toEqual(standings(state));
  });

  it('keeps going after a retirement, with a heavy time', () => {
    const state = finishStage(startStage(fresh()), null, clean);
    expect(state.next).toBe(1);
    expect(standings(state).at(-1)?.me).toBe(true);
  });

  it('allows a stage to be driven again twice, then counts it as a retirement', () => {
    let state = startStage(fresh());
    expect(state.retries).toBe(2);
    state = startStage(startStage(state));
    expect(state).toMatchObject({ retries: 0, next: 0, started: true });
    expect(startStage(state)).toMatchObject({ next: 1, started: false });
  });

  it('pays the podium best', () => {
    expect(prizeOf(cup, 1)).toBeGreaterThan(prizeOf(cup, 2));
    expect(prizeOf(cup, 3)).toBeGreaterThan(prizeOf(cup, 4));
    expect(prizeOf(cup, 8)).toBeGreaterThan(0);
  });

  it('survives storage, and drops anything broken', () => {
    const state = finishStage(startStage(fresh()), 200, clean);
    expect(parseCup(JSON.parse(JSON.stringify(state)))).toEqual(state);
    for (const bad of [null, 5, {}, { ...state, id: 'x' }, { ...state, times: ['a'] }, { ...state, damage: { engine: 'x' } }, { ...state, next: 99 }]) expect(parseCup(bad)).toBeNull();
  });
});

describe('rivals in trouble', () => {
  const seeds = Array.from({ length: 120 }, (_, i) => i + 1);
  const all = seeds.flatMap((seed) => [0, 1, 2, 3, 4, 5, 6].map((rival) => mishapOf(newCup(cup.id, 'yfour', seed), rival, 0)));

  it('go wide, get punctures, and retire, but usually do neither', () => {
    const share = (kind: string): number => all.filter((m) => m?.kind === kind).length / all.length;
    expect(share('wide')).toBeGreaterThan(0.1);
    expect(share('puncture')).toBeGreaterThan(0.03);
    expect(share('retired')).toBeGreaterThan(0.02);
    expect(all.filter((m) => m === null).length / all.length).toBeGreaterThan(0.6);
  });

  it('lose places in the standings, and the most by retiring', () => {
    for (const seed of seeds) {
      const state = finishStage(startStage(newCup(cup.id, 'yfour', seed)), 1, clean);
      const table = standings(state);
      const before = standings({ ...state, mishaps: undefined });
      for (const row of table.filter((r) => !r.me)) {
        const old = before.find((r) => r.name === row.name)?.time ?? 0;
        if (row.trouble) expect(row.time).toBeGreaterThan(old + 3);
        else expect(row.time).toBe(old);
      }
      const retired = table.findIndex((r) => r.trouble === 'retired');
      if (retired >= 0) expect(table.slice(retired).every((r) => r.trouble === 'retired')).toBe(true);
    }
  });

  it('does not change a cup begun before they existed', () => {
    const old: CupState = { ...newCup(cup.id, 'yfour', 7), mishaps: undefined };
    expect([0, 1, 2, 3, 4, 5, 6].every((r) => mishapOf(old, r, 0) === null)).toBe(true);
    expect(parseCup(JSON.parse(JSON.stringify(old)))).toEqual(old);
    expect(parseCup(JSON.parse(JSON.stringify(newCup(cup.id, 'yfour', 7))))?.mishaps).toBe(true);
  });
});

describe('service park', () => {
  const wrecked = (): CupState => {
    const damage = new Damage();
    for (let i = 0; i < 4; i++) damage.apply({ dv: { x: -6, y: 0, z: -12 }, point: { x: 0.8, y: 0, z: 1.8 } });
    return finishStage(startStage(fresh()), 200, damage.save());
  };

  it('has nothing to do on a sound car', () => {
    expect(jobsFor(clean)).toEqual([]);
  });

  it('always gives back four wheels', () => {
    const { damage } = repair(wrecked(), []);
    expect(damage.wheels.every((w) => w.attached && !w.flat)).toBe(true);
  });

  it('mends what was chosen and leaves the rest', () => {
    const state = wrecked();
    const jobs = jobsFor(state.damage);
    expect(jobs.map((j) => j.id)).toContain('engine');
    const after = repair(state, ['engine']);
    expect(after.damage.engine).toBe(0);
    expect(after.damage.panels.front).toBe(state.damage.panels.front);
    expect(jobsFor(repair(state, jobs.map((j) => j.id)).damage)).toEqual([]);
  });

  it('never sends out a car with a dead engine', () => {
    const state = wrecked();
    expect(repair({ ...state, damage: { ...state.damage, engine: 1 } }, []).damage.engine).toBeLessThan(0.7);
  });

  it('can suggest work that fits the time allowed, what matters most first', () => {
    const { damage } = wrecked();
    const best = bestJobs(damage);
    const minutes = jobsFor(damage).filter((j) => best.includes(j.id)).reduce((sum, j) => sum + j.minutes, 0);
    expect(best[0]).toBe('engine');
    expect(minutes).toBeLessThanOrEqual(SERVICE_MINUTES);
    expect(bestJobs(clean)).toEqual([]);
  });

  it('shows the car after each job', () => {
    const state = wrecked();
    expect(mended(state.damage, ['front']).parts.bumper_front.state).toBe('fixed');
    expect(mended(state.damage, ['front'])).toEqual(repair(state, ['front']).damage);
  });

  it('costs time only beyond the time allowed', () => {
    const state = wrecked();
    const jobs = jobsFor(state.damage);
    const minutes = jobs.reduce((sum, j) => sum + j.minutes, 0);
    expect(minutes).toBeGreaterThan(SERVICE_MINUTES);
    expect(repair(state, jobs.map((j) => j.id)).penalty).toBe((minutes - SERVICE_MINUTES) * 10);
    expect(repair(state, []).penalty).toBe(0);
  });
});

describe('credits', () => {
  const base = { metres: 3000, finished: true, record: false, simcade: false, daily: false };
  it('pay more for finishing, records, simcade, and the challenge', () => {
    const plain = rewardFor(base);
    expect(plain).toBeGreaterThan(0);
    expect(rewardFor({ ...base, finished: false })).toBeLessThan(plain / 1.5);
    for (const more of [{ record: true }, { simcade: true }, { daily: true }]) expect(rewardFor({ ...base, ...more })).toBeGreaterThan(plain);
    expect(rewardFor({ ...base, metres: 0, finished: false })).toBe(0);
  });

  it('buy one upgrade after about two stages', () => {
    const cheapest = Math.min(...UPGRADES.map((u) => priceOf(u, 1)));
    expect(cheapest / rewardFor(base)).toBeLessThan(2.5);
    for (const u of UPGRADES) expect(priceOf(u, 3)).toBeGreaterThan(priceOf(u, 2));
  });

  it('are spent on the next level of a part', () => {
    const profile = { ...defaultProfile('it'), credits: priceOf('engine', 1) + 10 };
    const after = buyUpgrade(profile, 'yfour', 'engine');
    expect(after?.credits).toBe(10);
    expect(after?.owned.yfour.engine).toBe(1);
    expect(after?.setups.yfour.levels.engine).toBe(1);
    expect(buyUpgrade({ ...profile, credits: 5 }, 'yfour', 'engine')).toBeNull();
  });

  it('cannot buy beyond the last level', () => {
    const p = defaultProfile('it');
    const profile = { ...p, credits: 1e9, owned: { ...p.owned, yfour: { ...p.owned.yfour, engine: MAX_LEVEL } } };
    expect(buyUpgrade(profile, 'yfour', 'engine')).toBeNull();
  });

  it('never fit a part that was not bought', () => {
    const owned = { ...STOCK_SETUP.levels, engine: 1 };
    expect(fitted({ ...STOCK_SETUP, levels: { ...STOCK_SETUP.levels, engine: 3, brakes: 2 } }, owned, false).levels).toMatchObject({ engine: 1, brakes: 0 });
  });

  it('leave earlier players the upgrades they already had', () => {
    const old = JSON.stringify({ setups: { yfour: { levels: { engine: 3, tyres: 2 } } } });
    const p = parseProfile(old, 'it');
    expect(p.owned.yfour).toMatchObject({ engine: 3, tyres: 2, brakes: 0 });
    expect(p.setups.yfour.levels.engine).toBe(3);
    expect(parseProfile(JSON.stringify(p), 'it')).toEqual(p);
  });
});
