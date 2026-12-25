import { Pipe, Resonator, Smooth, soft } from './dsp';

export interface EngineInput {
  readonly rpm: number;
  readonly throttle: number;
  /** Road speed in m/s, for the whine of the straight-cut gears. */
  readonly speed: number;
  /** Ignition is cut while the gearbox changes gear. */
  readonly shifting: boolean;
  /** 0 to 1. Share of explosions that a damaged engine misses. */
  readonly misfire: number;
  /** 0 is off. */
  readonly level: number;
}

const CYLINDERS = 4;
const LIMITER = 7450;
/** Metres of road per wheel turn, times gear teeth: the pitch of the final drive. */
const GEAR_TEETH_PER_METRE = 42;
const INPUT_TEETH = 19;

/**
 * Turbocharged four-cylinder rally engine. Each explosion is a burst of gas that travels
 * through its own header pipe and then the shared exhaust, so the note comes from the
 * same echoes as in a real car. No recordings are used.
 */
export class EngineSynth {
  private input: EngineInput = { rpm: 0, throttle: 0, speed: 0, shifting: false, misfire: 0, level: 0 };
  private readonly rpm: Smooth;
  private readonly throttle: Smooth;
  private readonly speed: Smooth;
  private readonly level: Smooth;
  /** Position in the four-stroke cycle, 0 to 1 over two turns. */
  private cycle = 0;
  private next = 0;
  private cut = false;
  private inGear = true;
  private readonly hit = new Float64Array(CYLINDERS);
  private readonly flow = new Float64Array(CYLINDERS);
  private bang = 0;
  private readonly headers: readonly Pipe[];
  private readonly tail: Pipe;
  private readonly rumble: Smooth;
  private readonly bright: Smooth;
  private readonly intakeBody: Resonator;
  private readonly intakeThroat: Resonator;
  private readonly valves: Resonator;
  private readonly hissLow: Smooth;
  private readonly dogs: Resonator;
  private spool = 0;
  private release = 0;
  private flutter = 0;
  private armed = false;
  private whinePhase = 0;
  private boxPhase = 0;
  private turboPhase = 0;

  constructor(private readonly rate: number, private readonly random: () => number = Math.random) {
    this.rpm = new Smooth(rate, 14);
    this.throttle = new Smooth(rate, 22);
    this.speed = new Smooth(rate, 8);
    this.level = new Smooth(rate, 9);
    // Unequal headers give the uneven growl.
    this.headers = [0.00215, 0.00262, 0.0024, 0.00298].map((s) => new Pipe(rate, s, 0.42, 5200));
    this.tail = new Pipe(rate, 0.0094, 0.5, 2300);
    this.rumble = new Smooth(rate, 38);
    this.bright = new Smooth(rate, 900);
    this.intakeBody = new Resonator(rate).tune(235, 0.006);
    this.intakeThroat = new Resonator(rate).tune(560, 0.003);
    this.valves = new Resonator(rate).tune(3600, 0.0011);
    this.hissLow = new Smooth(rate, 2600);
    this.dogs = new Resonator(rate).tune(410, 0.009);
  }

  set(input: EngineInput): void {
    this.input = input;
  }

  /** Fills one block: the exhaust, and everything heard from the engine bay and gearbox. */
  render(exhaust: Float32Array, bay: Float32Array): void {
    const { rate, random, input } = this;
    const dt = 1 / rate;
    // The dog rings of a sequential gearbox bang into place.
    let clunk = this.inGear === input.shifting ? 1 : 0;
    this.inGear = !input.shifting;
    for (let i = 0; i < exhaust.length; i++) {
      const rpm = this.rpm.step(input.rpm);
      const throttle = this.throttle.step(input.throttle);
      const speed = this.speed.step(Math.abs(input.speed));
      const level = this.level.step(input.level);
      const revs = rpm / 7600;

      this.cycle += (rpm / 120) * dt;
      let tick = 0;
      if (this.cycle >= (this.next + 1) / CYLINDERS) {
        this.explode(this.next, rpm, throttle);
        tick = 1;
        this.next++;
        if (this.next === CYLINDERS) {
          this.next = 0;
          this.cycle -= 1;
        }
      }

      // --- Exhaust ---
      const noise = random() * 2 - 1;
      let gas = 0;
      const fade = Math.exp(-dt / (0.0007 + 0.6 / Math.max(rpm, 600) / 8));
      for (let c = 0; c < CYLINDERS; c++) {
        const hit = (this.hit[c] ?? 0) * fade;
        this.hit[c] = hit;
        const flow = (this.flow[c] ?? 0) + (hit - (this.flow[c] ?? 0)) * Math.min(1, dt / 0.00012);
        this.flow[c] = flow;
        // Fast gas is turbulent, which gives the rasp.
        gas += this.headers[c]?.step(flow * (1 + noise * (0.28 + 0.35 * throttle))) ?? 0;
      }
      this.bang *= Math.exp(-dt / 0.011);
      const pipe = this.tail.step(gas + this.bang * noise);
      const steady = pipe - this.rumble.step(pipe);
      const edge = steady - this.bright.step(steady);
      const loud = 0.5 + 0.55 * revs;
      exhaust[i] = soft((steady * 0.62 + edge * (0.5 + 0.7 * throttle)) * loud * 1.15) * 0.8 * level;

      // --- Turbo ---
      const wanted = throttle * Math.min(1, Math.max(0, (rpm - 1900) / 3000));
      this.spool += (wanted - this.spool) * dt * (wanted > this.spool ? 2.6 : 1.3);
      if (throttle > 0.6) this.armed = true;
      else if (this.armed && throttle < 0.3) {
        this.armed = false;
        this.release = this.spool;
        this.flutter = 0;
      }
      this.release *= Math.exp(-dt / 0.2);
      // The compressor stalls in ever slower pulses: the "stututu" of a rally car.
      this.flutter += (17 + 16 * this.release) * dt;
      const chop = 0.35 + 0.65 * Math.max(0, Math.sin(2 * Math.PI * this.flutter));
      const hiss = noise - this.hissLow.step(noise);
      this.turboPhase = (this.turboPhase + (2300 + 6200 * this.spool) * dt) % 1;
      const turbo = Math.sin(2 * Math.PI * this.turboPhase) * 0.018 * this.spool ** 2 + hiss * (0.022 * this.spool + 0.34 * this.release * chop);

      // --- Intake, valves, and gears ---
      const breath = tick * (0.5 + 2.4 * throttle) + noise * throttle * (0.02 + 0.05 * revs);
      const intake = (this.intakeBody.step(breath) * 0.12 + this.intakeThroat.step(breath) * 0.1) * (0.35 + 0.65 * revs);
      const valves = this.valves.step(tick * (0.6 + 0.4 * random())) * 0.05;
      const gears = this.dogs.step(clunk) * 0.32;
      clunk = 0;
      const strain = 0.35 + 0.65 * throttle;
      this.whinePhase = (this.whinePhase + speed * GEAR_TEETH_PER_METRE * dt) % 1;
      this.boxPhase = (this.boxPhase + (rpm / 60) * INPUT_TEETH * dt) % 1;
      const w = 2 * Math.PI * this.whinePhase;
      const rolling = Math.min(1, speed / 16);
      const whine = (Math.sin(w) + 0.4 * Math.sin(2 * w + 0.6)) * 0.045 * rolling * strain + Math.sin(2 * Math.PI * this.boxPhase) * 0.012 * revs * strain;
      bay[i] = soft((intake + valves + gears + whine + turbo) * 1.2) * level;
    }
  }

  private explode(cylinder: number, rpm: number, throttle: number): void {
    const { random, input } = this;
    // The limiter skips every other explosion, which makes it stutter.
    this.cut = rpm > LIMITER && !this.cut;
    const dead = this.cut || random() < input.misfire * 0.35;
    const fuel = input.shifting ? 0.12 : 0.17 + 0.83 * throttle + 0.5 * Math.max(0, 1 - rpm / 2500);
    // No two explosions are the same, and least of all at idle.
    const luck = 1 + (random() - 0.5) * (0.14 + 0.3 * (1 - throttle));
    const own = [1, 0.9, 1.06, 0.95][cylinder] ?? 1;
    this.hit[cylinder] = (dead ? 0.05 : fuel) * luck * own;
    // Unburnt fuel lights up in the hot exhaust: anti-lag on lift-off, a crack on every gear change.
    const chance = input.shifting ? 0.2 : throttle < 0.12 && rpm > 2900 ? 0.025 + 0.06 * this.spool : dead && input.misfire > 0 ? 0.25 : 0;
    if (random() < chance) {
      const power = 0.7 + 0.9 * random();
      this.hit[cylinder] = power * 1.3;
      this.bang = power * 0.9;
    }
  }
}
