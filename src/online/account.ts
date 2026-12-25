/** Talks to the account service. */

export interface Player {
  readonly id: string;
  readonly name: string;
}

export type AccountError = 'email' | 'password' | 'name' | 'emailTaken' | 'nameTaken' | 'wrong' | 'busy' | 'offline';
export type Entry = { readonly player: Player; readonly save: string | null } | { readonly error: AccountError };

const ADDRESS = '/api/account';
const KNOWN: readonly string[] = ['email', 'password', 'name', 'emailTaken', 'nameTaken', 'wrong', 'busy'];

async function post(body: object, keepalive = false): Promise<Record<string, unknown>> {
  try {
    const response = await fetch(ADDRESS, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive, signal: AbortSignal.timeout(12_000),
    });
    return Object(await response.json()) as Record<string, unknown>;
  } catch {
    return { error: 'offline' };
  }
}

function entryOf(answer: Record<string, unknown>): Entry {
  const { id, name, save, error } = answer;
  if (typeof id === 'string' && typeof name === 'string') return { player: { id, name }, save: typeof save === 'string' ? save : null };
  return { error: typeof error === 'string' && KNOWN.includes(error) ? (error as AccountError) : 'offline' };
}

export const register = async (email: string, password: string, name: string, save: string): Promise<Entry> => entryOf(await post({ action: 'register', email, password, name, save }));
export const login = async (email: string, password: string): Promise<Entry> => entryOf(await post({ action: 'login', email, password }));
export const logout = async (): Promise<void> => void (await post({ action: 'logout' }));

export async function deleteAccount(password: string): Promise<AccountError | null> {
  const { error } = await post({ action: 'delete', password });
  return typeof error === 'string' ? (KNOWN.includes(error) ? (error as AccountError) : 'offline') : null;
}

/** Browsers refuse more than this in a request that outlives the page. */
const LAST_WORDS = 60_000;

/** Sends the progress. `leaving` lets the request outlive the page. Returns whether it arrived. */
export const upload = async (save: string, leaving = false): Promise<boolean> => (await post({ action: 'save', save }, leaving && save.length < LAST_WORDS)).error === undefined;

/** The player signed in on this computer, 'nobody', or null when the service cannot be reached. */
export async function whoAmI(): Promise<{ readonly player: Player; readonly save: string | null } | 'nobody' | null> {
  try {
    const response = await fetch(ADDRESS, { signal: AbortSignal.timeout(5000) });
    if (response.status === 401) return 'nobody';
    const entry = entryOf(Object(await response.json()) as Record<string, unknown>);
    return 'player' in entry ? entry : null;
  } catch {
    return null;
  }
}
