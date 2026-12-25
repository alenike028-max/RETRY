/** Friends, requests, and invitations to lobbies. Runs on the server. */
// The server runs this file as it is, so the endings are needed.
import { type Account, bodyOf, findByName, isForeign, namesOf, tidy, whoIs } from './accounts.js';
import type { Database } from './database.js';
import { reply } from './leaderboard.js';

const MOST_FRIENDS = 100;
/** Requests waiting for one player. */
const MOST_ASKS = 50;
/** Seconds after which a silent player counts as away. */
const AWAY = 90;
const REQUESTS_PER_MINUTE = 40;

export const isFriend = async (db: Database, id: string, other: string): Promise<boolean> => other in (await db.fields(`friends:${id}`));

/** Everything the friends page shows. */
async function overview(db: Database, { id }: Account, now: number): Promise<Response> {
  await db.set(`seen:${id}`, '1', AWAY);
  const [friends, asks, invites] = await Promise.all([db.fields(`friends:${id}`), db.fields(`asks:${id}`), db.fields(`invites:${id}`)]);
  const [friendIds, askIds] = [Object.keys(friends), Object.keys(asks)];
  const names = await namesOf(db, [...friendIds, ...askIds]);
  const seen = await db.many(friendIds.map((f) => `seen:${f}`));
  const people = (ids: readonly string[], from: number): { id: string; name: string }[] => ids.flatMap((one, i) => (names[from + i] ? [{ id: one, name: names[from + i] ?? '' }] : []));
  const online = new Set(friendIds.filter((_, i) => seen[i]));
  return reply({
    friends: people(friendIds, 0).map((f) => ({ ...f, online: online.has(f.id) })).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)),
    asks: people(askIds, friendIds.length),
    invites: Object.entries(invites).flatMap(([code, text]) => {
      const { name, until } = JSON.parse(text) as { name: string; until: number };
      return until > now ? [{ code, name }] : [];
    }),
  });
}

async function join(db: Database, a: string, b: string): Promise<void> {
  await Promise.all([db.setField(`friends:${a}`, b, '1'), db.setField(`friends:${b}`, a, '1'), db.removeField(`asks:${a}`, b), db.removeField(`asks:${b}`, a)]);
}

const full = async (db: Database, id: string): Promise<boolean> => Object.keys(await db.fields(`friends:${id}`)).length >= MOST_FRIENDS;

async function act(db: Database, me: Account, r: Record<string, unknown>): Promise<string | null> {
  const id = typeof r.id === 'string' ? r.id : '';
  if (r.action === 'ask') {
    const other = await findByName(db, tidy(r.name));
    if (!other) return 'unknown';
    if (other === me.id) return 'yourself';
    if (await isFriend(db, me.id, other)) return 'already';
    if (other in (await db.fields(`asks:${me.id}`))) await join(db, me.id, other);
    else if (Object.keys(await db.fields(`asks:${other}`)).length >= MOST_ASKS) return 'full';
    else await db.setField(`asks:${other}`, me.id, '1');
  } else if (r.action === 'accept') {
    if (!(id in (await db.fields(`asks:${me.id}`)))) return null;
    if ((await full(db, me.id)) || (await full(db, id))) return 'full';
    await join(db, me.id, id);
  } else if (r.action === 'refuse') await db.removeField(`asks:${me.id}`, id);
  else if (r.action === 'remove') await Promise.all([db.removeField(`friends:${me.id}`, id), db.removeField(`friends:${id}`, me.id)]);
  else return 'invalid';
  return null;
}

export async function handleFriends(request: Request, db: Database | null, now: () => number = Date.now): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'method' }, 405);
  if (!db) return reply({ error: 'unavailable' }, 503);
  if (isForeign(request)) return reply({ error: 'foreign' }, 403);
  try {
    const me = await whoIs(request, db);
    if (!me) return reply({ error: 'signedOut' }, 401);
    if (request.method === 'POST') {
      if ((await db.count(`social:${me.id}`, 60)) > REQUESTS_PER_MINUTE) return reply({ error: 'busy' }, 429);
      const error = await act(db, me, await bodyOf(request, 1000));
      if (error) return reply({ error }, 400);
    }
    return await overview(db, me, now());
  } catch (error) {
    console.error('Friends storage failed', error);
    return reply({ error: 'unavailable' }, 503);
  }
}
