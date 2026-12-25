import type { EngineInput } from './engineSynth';
import type { GroundInput } from './groundSynth';
import { ContactFilter, crashSound, landingSound, outdoorEcho, splashSound, wiperSound } from './impacts';
import workletUrl from './worklet.ts?worker&url';

/** Forces for which a crash is computed in advance, softest first. */
const CRASHES = [0.12, 0.35, 0.65, 1] as const;

export interface SoundFrame {
  readonly engine: EngineInput;
  readonly ground: GroundInput;
  /** Another car nearby. `pan` goes from -1, left, to 1, right. */
  readonly other: { readonly engine: EngineInput; readonly loudness: number; readonly pan: number } | null;
  /** 0 in the open, 1 inside a tunnel. */
  readonly tunnel: number;
}

/** Engine, road, weather, and impacts. Everything is computed, so there are no recordings to license. */
export class GameAudio {
  private context: AudioContext | null = null;
  private master!: GainNode;
  /** Sounds of the world, some of which come back as an echo. */
  private world!: GainNode;
  private echo!: GainNode;
  private exhaust!: { filter: BiquadFilterNode; gain: GainNode };
  private bay!: { filter: BiquadFilterNode; gain: GainNode };
  private engine: AudioWorkletNode | null = null;
  private ground: AudioWorkletNode | null = null;
  private other: { readonly node: AudioWorkletNode; readonly filter: BiquadFilterNode; readonly gain: GainNode; readonly pan: StereoPannerNode } | null = null;
  private last: SoundFrame | null = null;
  private hushed = true;
  private samples: { crashes: AudioBuffer[]; splash: AudioBuffer; landing: AudioBuffer; wiper: AudioBuffer } | null = null;
  private level = 0.7;
  private readonly contact = new ContactFilter();

  /** Browsers only allow sound after a click or key press. */
  unlock(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    const c = new AudioContext({ latencyHint: 'interactive' });
    this.context = c;
    this.master = c.createGain();
    this.master.gain.value = this.level;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.16;
    this.master.connect(limiter).connect(c.destination);
    this.world = c.createGain();
    this.world.connect(this.master);

    const buffer = (data: Float32Array<ArrayBuffer>): AudioBuffer => {
      const b = c.createBuffer(1, data.length, c.sampleRate);
      b.copyToChannel(data, 0);
      return b;
    };
    const space = c.createConvolver();
    space.buffer = buffer(outdoorEcho(c.sampleRate));
    this.echo = c.createGain();
    this.echo.gain.value = 0.2;
    this.world.connect(space).connect(this.echo).connect(this.master);
    this.samples = {
      crashes: CRASHES.map((force) => buffer(crashSound(c.sampleRate, force))),
      splash: buffer(splashSound(c.sampleRate)),
      landing: buffer(landingSound(c.sampleRate)),
      wiper: buffer(wiperSound(c.sampleRate)),
    };

    const route = (): { filter: BiquadFilterNode; gain: GainNode } => {
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.4;
      const gain = c.createGain();
      filter.connect(gain).connect(this.world);
      return { filter, gain };
    };
    this.exhaust = route();
    this.bay = route();
    void this.startSynths(c);
  }

  private async startSynths(c: AudioContext): Promise<void> {
    try {
      await c.audioWorklet.addModule(workletUrl);
    } catch (cause) {
      // Impacts and voices still work without it.
      console.warn('Engine sound is not available', cause);
      return;
    }
    this.engine = new AudioWorkletNode(c, 'retry-engine', { numberOfInputs: 0, outputChannelCount: [2] });
    const split = c.createChannelSplitter(2);
    this.engine.connect(split);
    split.connect(this.exhaust.filter, 0);
    split.connect(this.bay.filter, 1);
    this.ground = new AudioWorkletNode(c, 'retry-ground', { numberOfInputs: 0, outputChannelCount: [1] });
    this.ground.connect(this.world);
  }

  /** Null until the player has clicked or pressed a key. */
  get running(): AudioContext | null {
    return this.context;
  }

  setVolume(level: number): void {
    this.level = level;
    if (this.context) this.master.gain.setTargetAtTime(level, this.context.currentTime, 0.05);
  }

  update(frame: SoundFrame): void {
    const c = this.context;
    if (!c) return;
    this.last = frame;
    this.hushed = false;
    const { inside } = frame.ground;
    const set = (p: AudioParam, v: number): void => void p.setTargetAtTime(v, c.currentTime, 0.04);
    // The cabin muffles the exhaust, and lets the gears and the turbo through.
    set(this.exhaust.filter.frequency, inside ? 1500 : 11000);
    set(this.exhaust.gain.gain, inside ? 0.6 : 0.72);
    set(this.bay.filter.frequency, inside ? 7000 : 9500);
    set(this.bay.gain.gain, inside ? 0.95 : 0.5);
    set(this.echo.gain, (inside ? 0.05 : 0.2) + (inside ? 0.4 : 0.75) * frame.tunnel);
    this.engine?.port.postMessage(frame.engine);
    const scrape = Math.max(frame.ground.scrape, this.contact.rubbing(c.currentTime));
    this.ground?.port.postMessage({ ...frame.ground, scrape } satisfies GroundInput);
    this.hearOther(c, frame);
  }

  private hearOther(c: AudioContext, { other, ground: { inside } }: SoundFrame): void {
    // Made when first needed: most runs have no other cars.
    if (other && !this.other && this.engine) {
      const node = new AudioWorkletNode(c, 'retry-engine', { numberOfInputs: 0, outputChannelCount: [2] });
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      const gain = c.createGain();
      gain.gain.value = 0;
      const pan = c.createStereoPanner();
      node.connect(filter).connect(gain).connect(pan).connect(this.world);
      this.other = { node, filter, gain, pan };
    }
    if (!this.other) return;
    const set = (p: AudioParam, v: number): void => void p.setTargetAtTime(v, c.currentTime, 0.06);
    set(this.other.gain.gain, (other?.loudness ?? 0) * (inside ? 0.55 : 0.9));
    if (!other) return;
    // Air and the cabin take the high notes away.
    set(this.other.filter.frequency, (700 + 8000 * other.loudness) * (inside ? 0.35 : 1));
    set(this.other.pan.pan, other.pan * 0.85);
    this.other.node.port.postMessage(other.engine);
  }

  /** Fades every continuous sound, for menus and pauses. */
  hush(): void {
    if (this.hushed || !this.last) return;
    this.hushed = true;
    this.engine?.port.postMessage({ ...this.last.engine, level: 0 } satisfies EngineInput);
    this.ground?.port.postMessage({ ...this.last.ground, level: 0 } satisfies GroundInput);
    if (this.context) this.other?.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.06);
  }

  /** Start signal. */
  beep(high: boolean): void {
    const c = this.context;
    if (!c) return;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = high ? 990 : 495;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.09, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, c.currentTime + (high ? 0.7 : 0.22));
    o.connect(gain).connect(this.master);
    o.start();
    o.stop(c.currentTime + 0.8);
  }

  /** Metal on something hard. `strength` is the velocity change in m/s. */
  crash(strength: number): void {
    if (!this.context || !this.contact.hit(strength, this.context.currentTime)) return;
    const force = Math.min(1, strength / 12);
    const nearest = CRASHES.findIndex((f) => f >= force);
    this.play(this.samples?.crashes[nearest < 0 ? CRASHES.length - 1 : nearest], 0.35 + 0.65 * force, 0.88 + Math.random() * 0.26);
  }

  splash(pace: number): void {
    this.play(this.samples?.splash, 0.35 + 0.6 * pace, 0.9 + Math.random() * 0.2);
  }

  /** The car comes down after `air` seconds off the ground. */
  land(air: number): void {
    this.play(this.samples?.landing, Math.min(1, 0.25 + air * 0.8), 0.92 + Math.random() * 0.16);
  }

  wipe(): void {
    this.play(this.samples?.wiper, 0.22, 0.95 + Math.random() * 0.1);
  }

  private play(buffer: AudioBuffer | undefined, level: number, rate: number): void {
    const c = this.context;
    if (!c || !buffer) return;
    const source = c.createBufferSource();
    source.buffer = buffer;
    // Slightly different every time, so repeated knocks do not sound copied.
    source.playbackRate.value = rate;
    const gain = c.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(this.world);
    source.start();
  }
}
