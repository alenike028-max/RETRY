import type { SurfaceId } from '../physics/surfaces';

/** Filter frequency and loudness of tyres rolling and sliding on each surface. */
const TYRES: Readonly<Record<SurfaceId, readonly [tone: number, roll: number, slide: number]>> = {
  asphalt: [900, 0.05, 0.4],
  gravel: [1700, 0.24, 0.35],
  mud: [480, 0.2, 0.3],
  snow: [700, 0.12, 0.2],
  grass: [650, 0.12, 0.2],
  sand: [520, 0.16, 0.22],
  water: [1300, 0.4, 0.4],
};

export interface SoundFrame {
  readonly rpm: number;
  readonly throttle: number;
  readonly speed: number;
  readonly slide: number;
  readonly surface: SurfaceId;
  readonly rain: number;
  readonly wind: number;
  readonly inside: boolean;
  /** 0 silences the engine. */
  readonly engine: number;
  /** Broken engines misfire. */
  readonly misfire: number;
}

/** All sounds are synthesised, so there are no audio files to license. */
export class GameAudio {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private engine!: { low: OscillatorNode; mid: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private tyres!: { filter: BiquadFilterNode; gain: GainNode };
  private air!: { filter: BiquadFilterNode; gain: GainNode };
  private rain!: { gain: GainNode };
  private noise!: AudioBuffer;
  private level = 0.7;

  /** Browsers only allow sound after a click or key press. */
  unlock(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    const c = new AudioContext();
    this.context = c;
    this.master = c.createGain();
    this.master.gain.value = this.level;
    const limiter = c.createDynamicsCompressor();
    this.master.connect(limiter).connect(c.destination);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.2;
    const drive = c.createWaveShaper();
    drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6));
    const gain = c.createGain();
    gain.gain.value = 0;
    const voice = (type: OscillatorType, level: number, detune: number): OscillatorNode => {
      const o = c.createOscillator();
      o.type = type;
      o.detune.value = detune;
      const g = c.createGain();
      g.gain.value = level;
      o.connect(g).connect(drive);
      o.start();
      return o;
    };
    this.engine = { low: voice('sawtooth', 0.4, 0), mid: voice('sawtooth', 0.26, 9), sub: voice('square', 0.24, 0), filter, gain };
    drive.connect(filter).connect(gain).connect(this.master);
    this.tyres = this.hiss('bandpass', 1.1);
    this.air = this.hiss('lowpass', 0.4);
    const rain = this.hiss('highpass', 0.5);
    rain.filter.frequency.value = 2600;
    this.rain = rain;
  }

  setVolume(level: number): void {
    this.level = level;
    if (this.context) this.master.gain.setTargetAtTime(level, this.context.currentTime, 0.05);
  }

  update(f: SoundFrame): void {
    const c = this.context;
    if (!c) return;
    const now = c.currentTime;
    const set = (p: AudioParam, v: number, lag = 0.03): void => void p.setTargetAtTime(v, now, lag);
    // Four cylinders fire twice per turn of the crankshaft.
    const wobble = f.misfire > 0 ? 1 - f.misfire * 0.12 * Math.random() : 1;
    const base = (f.rpm / 30) * wobble;
    set(this.engine.low.frequency, base);
    set(this.engine.mid.frequency, base * 1.5);
    set(this.engine.sub.frequency, base / 2);
    set(this.engine.filter.frequency, 260 + f.rpm * (0.16 + 0.42 * f.throttle) * (f.inside ? 0.55 : 1));
    set(this.engine.gain.gain, f.engine * (0.1 + 0.16 * f.throttle + (f.rpm / 7600) * 0.08) * (Math.random() < f.misfire * 0.12 ? 0.2 : 1));
    const [tone, roll, slide] = TYRES[f.surface];
    const pace = Math.min(Math.abs(f.speed) / 30, 1);
    set(this.tyres.filter.frequency, tone * (0.7 + 0.6 * pace));
    set(this.tyres.gain.gain, roll * pace + slide * Math.min(f.slide, 1) * Math.min(1, pace * 3), 0.06);
    set(this.air.filter.frequency, 240 + 900 * pace);
    set(this.air.gain.gain, 0.16 * pace * pace + f.wind * 0.007, 0.15);
    set(this.rain.gain.gain, f.rain * (f.inside ? 0.075 : 0.045), 0.3);
  }

  /** Fades every continuous sound, for menus and pauses. */
  hush(): void {
    const c = this.context;
    if (!c) return;
    for (const { gain } of [this.engine, this.tyres, this.air, this.rain]) gain.gain.setTargetAtTime(0, c.currentTime, 0.08);
  }

  beep(high: boolean): void {
    const c = this.context;
    if (!c) return;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = high ? 990 : 495;
    this.fade(o, high ? 0.7 : 0.22, 0.09);
    o.start();
    o.stop(c.currentTime + 0.8);
  }

  /** Metal on something hard. `strength` is the velocity change in m/s. */
  crash(strength: number): void {
    const level = Math.min(0.9, 0.12 + strength * 0.055);
    this.burst(150 + strength * 6, 'lowpass', level, 0.32);
    this.burst(2600, 'bandpass', level * 0.4, 0.16);
  }

  splash(): void {
    this.burst(1200, 'bandpass', 0.55, 0.7);
  }

  private burst(frequency: number, type: BiquadFilterType, level: number, seconds: number): void {
    const c = this.context;
    if (!c) return;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    source.connect(filter);
    this.fade(filter, seconds, level);
    source.start(0, Math.random());
    source.stop(c.currentTime + seconds + 0.1);
  }

  private fade(node: AudioNode, seconds: number, level: number): void {
    const c = this.context;
    if (!c) return;
    const gain = c.createGain();
    gain.gain.setValueAtTime(level, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, c.currentTime + seconds);
    node.connect(gain).connect(this.master);
  }

  private hiss(type: BiquadFilterType, q: number): { filter: BiquadFilterNode; gain: GainNode } {
    const c = this.context;
    if (!c) throw new Error('Audio is locked');
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    const gain = c.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    return { filter, gain };
  }
}
