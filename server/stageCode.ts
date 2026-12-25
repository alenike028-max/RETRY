/** Short codes that hold everything needed to build a stage, so players can share one by typing it. Used by the game and the server. */

export interface StagePlan {
  /** 0 to 65535: which road, among those with the same settings. */
  readonly seed: number;
  /** Landscape, 0 to 4. */
  readonly land: number;
  /** 2 to 10. */
  readonly km: number;
  /** 0 to 4. */
  readonly twist: number;
  /** 0 to 4. */
  readonly hills: number;
  /** Road surface, 0 to 5. 0 is a mix that suits the landscape. */
  readonly road: number;
}

/** What each part may be: its smallest value, and how many values there are. */
const PARTS = [['road', 0, 6], ['hills', 0, 5], ['twist', 0, 5], ['km', 2, 9], ['land', 0, 5], ['seed', 0, 65_536]] as const;
/** Without I, L, O, and U, which are easy to misread. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SIZE = 7;
/** Spare values, used to notice typing mistakes. */
const CHECKS = 61;

const checkOf = (n: number): number => (n * 7 + 23) % CHECKS;

export function codeOf(plan: StagePlan): string {
  let n = 0;
  for (const [part, least, count] of [...PARTS].reverse()) n = n * count + Math.min(count - 1, Math.max(0, Math.round(plan[part]) - least));
  n = n * CHECKS + checkOf(n);
  let code = '';
  for (let i = 0; i < SIZE; i++) {
    code = (LETTERS[n % 32] ?? '0') + code;
    n = Math.floor(n / 32);
  }
  return code;
}

/** The stage behind a code, or null when it is not one. */
export function parseCode(text: unknown): StagePlan | null {
  if (typeof text !== 'string') return null;
  const code = text.trim().toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== SIZE) return null;
  let n = 0;
  for (const c of code) {
    const value = LETTERS.indexOf(c);
    if (value < 0) return null;
    n = n * 32 + value;
  }
  let rest = Math.floor(n / CHECKS);
  if (n % CHECKS !== checkOf(rest)) return null;
  const plan: Record<string, number> = {};
  for (const [part, least, count] of PARTS) {
    plan[part] = least + (rest % count);
    rest = Math.floor(rest / count);
  }
  return rest === 0 ? (plan as unknown as StagePlan) : null;
}

/** Stage ids of custom stages start like this, followed by the code. */
export const CUSTOM = 'mia-';

/** The plan of a custom stage id written in its one proper form, or null. */
export function planOfId(id: string): StagePlan | null {
  const plan = id.startsWith(CUSTOM) ? parseCode(id.slice(CUSTOM.length)) : null;
  return plan && id === CUSTOM + codeOf(plan) ? plan : null;
}
