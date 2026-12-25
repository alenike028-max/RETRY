import { Group } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { FREE, planRun } from '../src/game/event';
import { ARENA, ARENAS, bracket, finalists, finishHeat, type KnockoutState, newKnockout, opponentOf, opponentTime, outcome, parseKnockout, PRIZES, ROUNDS, startHeat } from '../src/game/knockout';
import { timesAlong } from '../src/game/pace';
import { Rivals } from '../src/game/rivals';
import { defaultProfile, parseProfile } from '../src/state/profile';
import { createWorld, initPhysics, PHYSICS_DT } from '../src/world/physicsWorld';
import { LANE } from '../src/world/route';
import { Stage } from '../src/world/stage';
import { STAGES } from '../src/world/stages';
import { buildSection, SECTION } from '../src/world/tile';

beforeAll(initPhysics);

const win = (s: KnockoutState): KnockoutState => finishHeat(startHeat(s), opponentTime(s) - 1);
const lose = (s: KnockoutState): KnockoutState => finishHeat(startHeat(s), opponentTime(s) + 1);
const fresh = (seed = 5): KnockoutState => newKnockout('yfour', seed);

describe('the knock-out', () => {
  it('needs three wins', () => {
    let state = fresh();
    for (const round of [0, 1, 2]) {
      expect(state.next).toBe(round);
      expect(outcome(state)).toBeNull();
      state = win(state);
    }
    expect(outcome(state)).toEqual({ place: 1, prize: PRIZES[3] });
  });
  it('is over at the first defeat, and pays for the rounds won', () => {
    expect(outcome(lose(fresh()))).toEqual({ place: 5, prize: PRIZES[0] });
    expect(outcome(lose(win(fresh())))).toEqual({ place: 3, prize: PRIZES[1] });
    expect(outcome(lose(win(win(fresh()))))).toEqual({ place: 2, prize: PRIZES[2] });
    expect(outcome(finishHeat(startHeat(fresh()), null))?.place).toBe(5);
  });
  it('goes to whoever crosses the line first, even after a collision has slowed the opponent', () => {
    const state = startHeat(fresh());
    const plan = opponentTime(state);
    const after = finishHeat(state, plan + 5, plan + 9);
    expect(after.next).toBe(1);
    expect(bracket(after)[0]?.[0]).toMatchObject({ winner: 'me', times: [plan + 5, plan + 9] });
    expect(finishHeat(state, plan - 1, plan - 2).out).toBe(true);
  });
  it('allows one heat to be started again', () => {
    const again = startHeat(startHeat(fresh()));
    expect(outcome(again)).toBeNull();
    expect(again.retries).toBe(0);
    expect(outcome(startHeat(again))?.place).toBe(5);
  });
  it('shows a bracket whose winners go on', () => {
    for (let seed = 1; seed < 30; seed++) {
      const heats = bracket(win(win(win(fresh(seed)))));
      expect(heats.map((r) => r.length)).toEqual([4, 2, 1]);
      expect(new Set(heats[0]?.flatMap((h) => h.drivers)).size).toBe(8);
      for (const round of [1, 2]) {
        const before = heats[round - 1]?.map((h) => h.winner);
        expect(heats[round]?.flatMap((h) => h.drivers)).toEqual(before);
      }
      expect(heats[2]?.[0]?.winner).toBe('me');
    }
  });
  it('puts three different drivers on the podium', () => {
    for (const end of [win(win(win(fresh()))), lose(win(win(fresh()))), lose(win(fresh()))]) {
      const top = finalists(end);
      expect(new Set(top).size).toBe(3);
      expect(top.indexOf('me')).toBe(end.next === 3 ? 0 : end.next === 2 ? 1 : top.indexOf('me'));
      if (end.next === 1) expect(top.slice(0, 2)).not.toContain('me');
    }
  });
  it('hides rounds that have not been driven, and the opponent is the one in the bracket', () => {
    const state = win(fresh(9));
    const heats = bracket(state);
    expect(heats[0]?.every((h) => h.winner !== null)).toBe(true);
    expect(heats[1]?.every((h) => h.winner === null)).toBe(true);
    expect(heats[1]?.[0]?.drivers).toEqual(['me', opponentOf(state)]);
    expect(heats[2]?.[0]?.drivers).toEqual([null, null]);
  });
  it('gets harder', () => {
    for (let seed = 1; seed < 30; seed++) {
      const first = fresh(seed);
      const second = win(first);
      const pace = (s: KnockoutState): number => opponentTime(s) / (timesAlong(ARENA, ROUNDS[s.next]?.weather ?? 'sun').at(-1) ?? 1);
      expect(pace(first)).toBeGreaterThan(pace(second));
      expect(pace(second)).toBeGreaterThan(pace(win(second)));
      expect(pace(win(second))).toBeGreaterThan(0.97);
      expect(pace(first)).toBeLessThan(1.17);
    }
  });
  it('is saved with the profile, and bad data is dropped', () => {
    const state = win(fresh());
    expect(parseProfile(JSON.stringify({ knockout: state }), 'it').knockout).toEqual(state);
    expect(parseKnockout({ ...state, car: 'tractor' })).toBeNull();
    expect(parseKnockout({ ...state, times: [] })).toBeNull();
    expect(parseKnockout(null)).toBeNull();
  });
  it('plans a heat with one opponent in the other lane', () => {
    const profile = { ...defaultProfile('it'), knockout: fresh() };
    const plan = planRun({ kind: 'knockout' }, profile, Math.random);
    expect(plan.spec).toBe(ARENA);
    expect(plan.rivals).toHaveLength(1);
    expect(plan.rivals?.[0]).toMatchObject({ head: 0, lane: LANE, time: opponentTime(profile.knockout), name: opponentOf(profile.knockout) });
    expect(planRun({ kind: 'knockout' }, defaultProfile('it'), Math.random).event).toEqual(FREE);
  });
});

describe('the arena', () => {
  const stage = new Stage(ARENA, false);
  const walls = () => {
    const barriers = [];
    for (let i = 0; i < stage.finish; i += SECTION) barriers.push(...buildSection(stage, i / SECTION).barriers);
    return { barriers };
  };
  it('is not one of the normal stages', () => expect(STAGES).not.toContain(ARENA));
  it('is one road with nothing between the lanes, and walls along both edges', () => {
    const { barriers } = walls();
    expect(barriers.length).toBeGreaterThan(300);
    for (const b of barriers) {
      const near = stage.road(b.x, b.z);
      const gap = near.distance - stage.route.half(near.index);
      expect(gap).toBeGreaterThan(0.2);
      expect(gap).toBeLessThan(1.2);
    }
  });
  it('narrows in places, but two cars still fit', () => {
    const pinches = stage.route.features.filter((f) => f.kind === 'narrow');
    expect(pinches.length).toBeGreaterThanOrEqual(2);
    for (const f of pinches) {
      const half = stage.route.half((f.from + f.to) / 2);
      expect(half).toBeLessThan(3.5);
      expect(half).toBeGreaterThan(2.6);
    }
  });
  it('has no bend too tight for a lane between walls', () => {
    for (let i = stage.start; i < stage.finish; i++) expect(Math.abs(stage.route.curvature(i))).toBeLessThan(1 / 28);
    expect(stage.route.notes.some((n) => n.kind === 'hairpin')).toBe(false);
  });
  it('keeps its gates clear of both lanes', () => {
    const { props } = stage.roadside.between(0, stage.finish + 20);
    expect(props.some((p) => p.kind === 'gate')).toBe(false);
    for (const p of props.filter((o) => o.kind === 'post')) {
      const near = stage.road(p.x, p.z);
      expect(near.distance - stage.route.half(near.index)).toBeGreaterThan(0.6);
    }
  });
  it('starts the player in the right lane and puts them back there', () => {
    for (const pose of [stage.startPose(), stage.recoverPose(stage.start + 400)]) {
      const near = stage.road(pose.x, pose.z);
      expect(near.across).toBeCloseTo(-LANE, 0);
    }
  });
  it('is level beside the road, with stands full of people', () => {
    const { props, people } = stage.roadside.between(stage.start + 100, stage.finish - 60);
    const stands = props.filter((p) => p.kind === 'stand');
    expect(stands.length).toBeGreaterThan(8);
    expect(people.length).toBeGreaterThan(stands.length * 12);
    for (const s of stands) {
      const near = stage.road(s.x, s.z);
      expect(near.distance - stage.route.half(near.index)).toBeGreaterThan(2);
      expect(Math.abs(s.y - near.height)).toBeLessThan(0.3);
    }
  });
  it.each(ARENAS.map((a) => [a.name, a] as const))('keeps the opponent in its lane, and on time: %s', (_, spec) => {
    const stage = new Stage(spec, false);
    const world = createWorld();
    const time = (timesAlong(spec, 'sun').at(-1) ?? 0) * 1.1;
    const rivals = new Rivals(stage, world, { add: () => undefined, remove: () => undefined }, [{ name: 'Rossi', time, head: 0, lane: LANE }], timesAlong(spec, 'sun'), () => new Group());
    const [car] = rivals.cars;
    let finish = 0;
    for (let t = 0; t < time + 6; t += PHYSICS_DT) {
      // The player is level with it all the way.
      rivals.step(PHYSICS_DT, { index: car?.index ?? 0, across: -LANE, speed: 20 });
      world.step();
      rivals.settle();
      if (!car) break;
      if (car.index < stage.finish) expect(car.across).toBeGreaterThan(1.3);
      if (car.index < stage.finish) expect(car.across).toBeLessThan(stage.route.half(car.index) - 0.7);
      if (!finish && car.index >= stage.finish) finish = t;
    }
    expect(Math.abs(finish - time)).toBeLessThan(0.4);
    world.free();
  }, 30_000);
  it('can be hit, loses time, and works it back', () => {
    const world = createWorld();
    const times = timesAlong(ARENA, 'sun');
    const rivals = new Rivals(stage, world, { add: () => undefined, remove: () => undefined }, [{ name: 'Rossi', time: (times.at(-1) ?? 0) * 1.1, head: 0, lane: LANE }], times, () => new Group());
    const [car] = rivals.cars;
    if (!car) throw new Error('No car');
    let after = 0;
    for (let t = 0; t < 14; t += PHYSICS_DT) {
      if (Math.abs(t - 8) < PHYSICS_DT / 2) {
        const before = car.body.linvel();
        car.body.applyImpulse({ x: 1250 * 5, y: 0, z: -1250 * 6 }, true);
        after = Math.hypot(car.body.linvel().x - before.x, car.body.linvel().z - before.z);
      }
      rivals.step(PHYSICS_DT, { index: -999, across: 0, speed: 0 });
      world.step();
      rivals.settle();
    }
    expect(after).toBeGreaterThan(6);
    expect(car.across).toBeGreaterThan(1.3);
    world.free();
  });
  it('pushes a little harder when the player is ahead', () => {
    const drive = (lead: number): number => {
      const world = createWorld();
      const times = timesAlong(ARENA, 'sun');
      const rivals = new Rivals(stage, world, { add: () => undefined, remove: () => undefined }, [{ name: 'Rossi', time: (times.at(-1) ?? 0) * 1.1, head: 0, lane: LANE }], times, () => new Group());
      const [car] = rivals.cars;
      for (let t = 0; t < 20; t += PHYSICS_DT) {
        rivals.step(PHYSICS_DT, { index: (car?.index ?? 0) + lead, across: -LANE, speed: 20 });
        world.step();
        rivals.settle();
      }
      world.free();
      return car?.index ?? 0;
    };
    const [behind, level, ahead] = [drive(-40), drive(0), drive(40)];
    expect(ahead - level).toBeGreaterThan(4);
    expect(level - behind).toBeGreaterThan(4);
    expect(ahead - behind).toBeLessThan(40);
  });
  it('does not drive into a player who is in front of it in its lane', () => {
    const world = createWorld();
    const times = timesAlong(ARENA, 'sun');
    const rivals = new Rivals(stage, world, { add: () => undefined, remove: () => undefined }, [{ name: 'Rossi', time: (times.at(-1) ?? 0) * 1.1, head: 0, lane: LANE }], times, () => new Group());
    const [car] = rivals.cars;
    if (!car) throw new Error('No car');
    let player = stage.start + 30;
    for (let t = 0; t < 16; t += PHYSICS_DT) {
      if (t > 1) player += 7 * PHYSICS_DT;
      rivals.step(PHYSICS_DT, { index: player, across: LANE, speed: 7 });
      world.step();
      rivals.settle();
      // Bumper to bumper is 4.1 m between the middles.
      if (Math.abs(car.across - LANE) < 1.9) expect(Math.abs(player - car.index)).toBeGreaterThan(4.1);
    }
    rivals.makeRoom(car?.index ?? 0);
    expect(rivals.catching((car?.index ?? 0) - 30, 90)).toBeNull();
    world.free();
  }, 30_000);
});
