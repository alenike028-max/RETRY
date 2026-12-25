import type { Language } from '../ui/i18n';

/** Start and length in seconds of each recorded line. */
export type LineIndex = Readonly<Record<string, readonly [from: number, length: number]>>;

export interface Clip {
  readonly from: number;
  readonly length: number;
  /** Seconds after the first clip starts. */
  readonly after: number;
}

/** Breath between two lines said together. */
const BREATH = 0.05;

/** Places recorded lines one after the other. Null when one of them was never recorded. */
export function lineUp(lines: readonly string[], index: LineIndex): Clip[] | null {
  const out: Clip[] = [];
  let after = 0;
  for (const line of lines) {
    const place = index[line];
    if (!place) return null;
    out.push({ from: place[0], length: place[1], after });
    after += place[1] + BREATH;
  }
  return out;
}

interface Recording {
  readonly sound: AudioBuffer;
  readonly index: LineIndex;
}

/** How much faster an excited co-driver talks. */
const HURRY = 0.07;
/** A line may wait this long, in seconds, for the one before. After that it takes over. */
const PATIENCE = 0.7;

/** The device's voice for a language, 'none' if it only speaks others, or null while the list is still loading. */
export function deviceVoice(all: readonly SpeechSynthesisVoice[], language: Language): SpeechSynthesisVoice | 'none' | null {
  if (all.length === 0) return null;
  const voices = all.filter((v) => v.lang.startsWith(language));
  // Voices from the internet can start a second late.
  return voices.find((v) => v.localService) ?? voices[0] ?? 'none';
}

/**
 * The co-driver, heard over the helmet intercom. Lines are recorded in advance,
 * and the device's own voices read whatever is missing.
 */
export class CoDriverVoice {
  enabled = true;
  /** 0 calm, 1 flat out. */
  pressure = 0;
  /** Seconds from asking for a line to its last word, learnt from the lines so far. */
  private usual = 1.4;
  private freeAt = 0;
  private level = 1;
  private context: AudioContext | null = null;
  private intercom!: GainNode;
  private out!: GainNode;
  private readonly recordings = new Map<Language, Recording | null>();
  private playing: { readonly source: AudioBufferSourceNode; readonly gain: GainNode }[] = [];

  set volume(level: number) {
    this.level = level;
    if (this.context) this.out.gain.setTargetAtTime(level * 1.15, this.context.currentTime, 0.03);
  }

  /** Browsers only allow sound after a click, so the context comes late. */
  attach(context: AudioContext): void {
    if (this.context) return;
    this.context = context;
    this.intercom = context.createGain();
    this.out = context.createGain();
    this.out.gain.value = this.level * 1.15;
    const low = context.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 210;
    const high = context.createBiquadFilter();
    high.type = 'lowpass';
    high.frequency.value = 6200;
    const presence = context.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2300;
    presence.Q.value = 0.8;
    presence.gain.value = 4;
    const press = context.createDynamicsCompressor();
    press.threshold.value = -22;
    press.ratio.value = 4;
    press.attack.value = 0.003;
    press.release.value = 0.12;
    this.intercom.connect(low).connect(high).connect(presence).connect(press).connect(this.out).connect(context.destination);
  }

  /** Loads the recordings of a language. Until they arrive the device's voice is used. */
  async load(language: Language): Promise<void> {
    const { context } = this;
    if (!context || this.recordings.has(language)) return;
    this.recordings.set(language, null);
    try {
      const [index, sound] = await Promise.all([
        fetch(`/voice/${language}.json`).then((r) => r.json() as Promise<LineIndex>),
        fetch(`/voice/${language}.mp3`).then((r) => r.arrayBuffer()).then((data) => context.decodeAudioData(data)),
      ]);
      this.recordings.set(language, { index, sound });
    } catch (cause) {
      console.warn('The recorded co-driver is not available', cause);
    }
  }

  private get now(): number {
    return performance.now() / 1000;
  }

  /** Seconds a line asked for now needs, including the one still being read. */
  get talk(): number {
    return this.enabled ? this.usual + Math.min(PATIENCE, Math.max(0, this.freeAt - this.now)) : 0;
  }

  /** `sample` is false for lines that say nothing about how long pace notes take. */
  say(lines: string | readonly string[], language: Language, sample = false): void {
    if (!this.enabled) return;
    const all = typeof lines === 'string' ? [lines] : lines;
    const recording = this.recordings.get(language);
    const clips = recording && lineUp(all, recording.index);
    if (recording && clips) this.play(recording.sound, clips, sample);
    else this.read(all.join('. '), language);
  }

  private play(sound: AudioBuffer, clips: readonly Clip[], sample: boolean): void {
    const { context } = this;
    if (!context) return;
    const left = Math.max(0, this.freeAt - this.now);
    // A late note is worse than a missing one.
    if (left > PATIENCE) this.hush();
    const wait = left > PATIENCE ? 0.06 : left;
    const rate = 1 + HURRY * Math.min(1, Math.max(0, this.pressure)) + (Math.random() - 0.5) * 0.02;
    const start = context.currentTime + wait;
    for (const { from, length, after } of clips) {
      const source = context.createBufferSource();
      source.buffer = sound;
      source.playbackRate.value = rate;
      const gain = context.createGain();
      source.connect(gain).connect(this.intercom);
      source.start(start + after / rate, from, length);
      const voice = { source, gain };
      this.playing.push(voice);
      source.onended = () => {
        this.playing = this.playing.filter((v) => v !== voice);
        gain.disconnect();
      };
    }
    const last = clips.at(-1);
    const length = last ? (last.after + last.length) / rate : 0;
    this.freeAt = this.now + wait + length;
    if (sample) this.usual += (Math.min(length, 4) - this.usual) * 0.3;
  }

  private read(text: string, language: Language): void {
    if (typeof speechSynthesis === 'undefined') return;
    if (speechSynthesis.pending) speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.lang = language === 'it' ? 'it-IT' : 'en-GB';
    const voice = deviceVoice(speechSynthesis.getVoices(), language);
    if (voice === 'none') return;
    line.voice = voice;
    line.rate = 1.4;
    line.volume = this.level;
    this.freeAt = Math.max(this.now, this.freeAt) + this.usual;
    line.onend = () => (this.freeAt = this.now);
    speechSynthesis.speak(line);
  }

  get speaking(): boolean {
    return this.now < this.freeAt;
  }

  /** Fades out what is being said. */
  private hush(): void {
    const { context } = this;
    if (!context) return;
    for (const { source, gain } of this.playing) {
      gain.gain.setTargetAtTime(0, context.currentTime, 0.015);
      source.stop(context.currentTime + 0.06);
    }
    this.playing = [];
  }

  stop(): void {
    this.freeAt = 0;
    this.hush();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
