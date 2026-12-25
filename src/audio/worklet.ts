import { type EngineInput, EngineSynth } from './engineSynth';
import { type GroundInput, GroundSynth } from './groundSynth';

// The audio thread has its own globals, which TypeScript's DOM library does not describe.
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class EngineProcessor extends AudioWorkletProcessor {
  private readonly synth = new EngineSynth(sampleRate);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<EngineInput>) => this.synth.set(e.data);
  }

  process(_: Float32Array[][], [output]: Float32Array[][]): boolean {
    const [exhaust, bay] = output ?? [];
    if (exhaust && bay) this.synth.render(exhaust, bay);
    return true;
  }
}

class GroundProcessor extends AudioWorkletProcessor {
  private readonly synth = new GroundSynth(sampleRate);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<GroundInput>) => this.synth.set(e.data);
  }

  process(_: Float32Array[][], [output]: Float32Array[][]): boolean {
    if (output?.[0]) this.synth.render(output[0]);
    return true;
  }
}

registerProcessor('retry-engine', EngineProcessor);
registerProcessor('retry-ground', GroundProcessor);
