import type { PaceNote } from '../world/route';

/** Metres of warning at standstill, and seconds between the last word and the bend. */
const LEAD_DISTANCE = 34;
const LEAD_TIME = 3;
/** Notes closer than this to the end of the one before are read with it. */
const CHAIN_GAP = 45;
const CHAIN_LENGTH = 3;

function follows(due: readonly PaceNote[], note: PaceNote): boolean {
  const last = due.at(-1);
  return !!last && due.length < CHAIN_LENGTH && note.index - last.index - last.length < CHAIN_GAP;
}

/** Decides when the co-driver reads each note. The list may keep growing. */
export class PaceCaller {
  private next = 0;

  constructor(private readonly notes: readonly PaceNote[]) {}

  /** Notes to read now. `talk` is how many seconds the co-driver needs to say them. */
  update(index: number, speed: number, talk = 0): PaceNote[] {
    const reach = index + LEAD_DISTANCE + Math.max(0, speed) * (LEAD_TIME + talk);
    const due: PaceNote[] = [];
    for (let note = this.notes[this.next]; note && (note.index <= reach || follows(due, note)); note = this.notes[this.next]) {
      this.next++;
      if (note.index + note.length > index) due.push(note);
    }
    return due;
  }

  /** Seconds until the next note has to be read. */
  quietFor(index: number, speed: number): number {
    const note = this.notes[this.next];
    if (!note) return Infinity;
    const v = Math.max(speed, 1);
    return Math.max(0, (note.index - index - LEAD_DISTANCE) / v - LEAD_TIME);
  }

  /** The next notes that have not been passed yet. */
  upcoming(index: number, count: number): PaceNote[] {
    const out: PaceNote[] = [];
    for (let i = Math.max(0, this.next - 6); i < this.notes.length && out.length < count; i++) {
      const note = this.notes[i];
      if (note && note.index > index) out.push(note);
    }
    return out;
  }
}
