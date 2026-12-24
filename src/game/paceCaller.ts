import type { PaceNote } from '../world/route';

/** Metres of warning at standstill, and seconds of warning added with speed. */
const LEAD_DISTANCE = 32;
const LEAD_TIME = 3;

/** Decides when the co-driver reads each note. The list may keep growing. */
export class PaceCaller {
  private next = 0;

  constructor(private readonly notes: readonly PaceNote[]) {}

  /** Notes to read now. */
  update(index: number, speed: number): PaceNote[] {
    const reach = index + LEAD_DISTANCE + Math.max(0, speed) * LEAD_TIME;
    const due: PaceNote[] = [];
    for (let note = this.notes[this.next]; note && note.index <= reach; note = this.notes[this.next]) {
      this.next++;
      if (note.index + note.length > index) due.push(note);
    }
    return due;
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
