import type { NoteKind, PaceNote } from '../world/route';

/** How far each grade of bend turns, in degrees, from 1 (tight) to 6 (fast). */
const TURN = [0, 115, 92, 70, 50, 33, 18];

const SHAPES: Readonly<Record<Exclude<NoteKind, 'left' | 'right' | 'hairpin'>, string>> = {
  jump: 'M6 40H20L30 26M36 22Q42 17 46 24M46 24l-7-1M46 24l1-7M36 40H46',
  crest: 'M5 38Q16 38 20 28T26 18T32 28T47 38',
  bridge: 'M4 24H48M4 24Q26 8 48 24M14 24V40M38 24V40',
  ford: 'M5 26q5-6 10 0t10 0t10 0t10 0M5 37q5-6 10 0t10 0t10 0t10 0M26 6v12M21 13l5 5l5-5',
  narrow: 'M14 46V34L21 26V6M38 46V34L31 26V6',
  leap: 'M3 42H16L26 25M31 17Q39 6 47 18M47 18l-8-2M47 18l1-8M34 42H49M8 47H44',
  torrent: 'M5 22q5-6 10 0t10 0t10 0t10 0M5 32q5-6 10 0t10 0t10 0t10 0M5 42q5-6 10 0t10 0t10 0t10 0M26 2v11M21 9l5 5l5-5',
  tunnel: 'M7 45V25A19 18 0 0 1 45 25V45M16 45V28A10 10 0 0 1 36 28V45M26 45V40M26 34V29',
  village: 'M4 45V27L14 17L24 27V45M11 45V35H17V45M28 45V18L38 8L48 18V45M35 45V34H41V45',
  accident: 'M26 7L47 44H5ZM26 20V32M26 37V39',
  animals: 'M10 42L15 30H34L40 42M15 30L12 24M34 30L40 18L46 20M40 18L36 8M40 18L44 7M20 30V42M31 30V42',
};

/** Arrow that bends as much as the road does. */
function bendPath(degrees: number, side: 1 | -1): string {
  const a = (degrees * Math.PI) / 180;
  const r = 13;
  // The road enters from below, then curves by `a` around a centre to one side.
  const cx = 26 + side * r;
  const x = cx - side * r * Math.cos(a);
  const y = 28 - r * Math.sin(a);
  const [dx, dy] = [side * Math.sin(a), -Math.cos(a)];
  const [ex, ey] = [x + dx * 12, y + dy * 12];
  const head = (turn: number): string => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return `${(ex - (dx * c - dy * s) * 9).toFixed(1)} ${(ey - (dx * s + dy * c) * 9).toFixed(1)}`;
  };
  return `M26 47V28A${r} ${r} 0 ${degrees > 180 ? 1 : 0} ${side > 0 ? 1 : 0} ${x.toFixed(1)} ${y.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}M${head(0.6)}L${ex.toFixed(1)} ${ey.toFixed(1)}L${head(-0.6)}`;
}

export function NoteIcon({ note }: { note: PaceNote }) {
  const { kind, grade } = note;
  let path: string;
  if (kind === 'hairpin') path = bendPath(172, grade > 0 ? -1 : 1);
  else if (kind === 'left' || kind === 'right') path = bendPath(TURN[grade] ?? 40, kind === 'left' ? -1 : 1);
  else path = SHAPES[kind];
  return (
    <svg viewBox="0 0 52 52" className="note-icon" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
