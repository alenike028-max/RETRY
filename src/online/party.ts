import type { DrivingMode } from '../physics/assists';
import type { WeatherId } from '../world/weather';
import { Mesh } from './mesh';

export interface RaceSetup {
  readonly stage: string;
  readonly weather: WeatherId;
  /** Against the clock, or all on the road at once. */
  readonly mode: 'time' | 'together';
  readonly driving: DrivingMode;
}

export interface LobbyMember {
  readonly id: string;
  readonly name: string;
  readonly car: string;
  readonly ready: boolean;
  readonly result: { readonly round: number; readonly time: number | null } | null;
}

export interface Lobby {
  readonly code: string;
  readonly me: string;
  readonly host: string;
  readonly setup: RaceSetup;
  readonly members: readonly LobbyMember[];
  readonly start: { readonly round: number; readonly luck: number; readonly runners: readonly string[] } | null;
  /** Moment of the go signal on the service's clock, in milliseconds. */
  readonly go: number | null;
  /** Players whose computers are connected with this one. */
  readonly linked: readonly string[];
}

export interface Social {
  readonly friends: readonly { readonly id: string; readonly name: string; readonly online: boolean }[];
  readonly asks: readonly { readonly id: string; readonly name: string }[];
  readonly invites: readonly { readonly code: string; readonly name: string }[];
}

export type SocialError = 'unknown' | 'yourself' | 'already' | 'full' | 'gone' | 'waiting' | 'offline';
const KNOWN: readonly string[] = ['unknown', 'yourself', 'already', 'full', 'gone', 'waiting'];

async function ask(address: string, body?: object): Promise<Record<string, unknown>> {
  try {
    const response = await fetch(address, {
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000),
    });
    return Object(await response.json()) as Record<string, unknown>;
  } catch {
    return { error: 'offline' };
  }
}

const errorIn = ({ error }: Record<string, unknown>): SocialError | null => (error === undefined ? null : KNOWN.includes(String(error)) ? (error as SocialError) : 'offline');

/** Reads or changes the player's friends. */
export async function friends(body?: { readonly action: 'ask'; readonly name: string } | { readonly action: 'accept' | 'refuse' | 'remove'; readonly id: string }): Promise<Social | SocialError> {
  const answer = await ask('/api/friends', body);
  return errorIn(answer) ?? (answer as unknown as Social);
}

/** Milliseconds between two looks at the lobby: while everybody is loading, in the lobby, and on the road. */
const PACE = { loading: 900, lobby: 2500, road: 9000 } as const;
export type Moment = keyof typeof PACE;

/** The lobby this player is in, kept up to date, and the connections to the others. */
export class Party {
  lobby: Lobby | null = null;
  moment: Moment = 'lobby';
  /** Milliseconds that the service's clock is ahead of this one. */
  private ahead = 0;
  private bestTrip = Infinity;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Requests wait for each other: two at once could undo each other's changes. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly mesh: Mesh;

  constructor(private readonly changed: (lobby: Lobby | null) => void, hear: (from: string, data: unknown) => void) {
    this.mesh = new Mesh((to, data) => void this.act({ action: 'signal', to, data }), hear, () => {
      if (this.lobby) this.show({ ...this.lobby, linked: this.mesh.linked });
    });
    window.addEventListener('pagehide', () => {
      if (this.lobby) navigator.sendBeacon('/api/lobby', JSON.stringify({ action: 'leave', code: this.lobby.code }));
    });
  }

  /** Milliseconds, on the clock that all players share. */
  get now(): number {
    return Date.now() + this.ahead;
  }

  create(car: string, setup: RaceSetup): Promise<SocialError | null> {
    return this.request({ action: 'create', car, setup });
  }

  async join(code: string, car: string): Promise<SocialError | null> {
    if (this.lobby && this.lobby.code !== code) await this.leave();
    return this.request({ action: 'join', code, car });
  }

  /** Does something in the present lobby. */
  act(body: { readonly action: string } & Record<string, unknown>): Promise<SocialError | null> {
    return this.lobby ? this.request({ ...body, code: this.lobby.code }) : Promise.resolve('gone');
  }

  async leave(): Promise<void> {
    if (!this.lobby) return;
    const { code } = this.lobby;
    this.forget();
    await ask('/api/lobby', { action: 'leave', code });
  }

  broadcast(data: ArrayBuffer): void {
    this.mesh.broadcast(data);
  }

  /** Looks at the lobby now, and then again at the pace of the moment. */
  hurry(moment: Moment): void {
    if (this.moment === moment) return;
    this.moment = moment;
    if (this.lobby) this.wait(moment === 'road' ? PACE.road : 0);
  }

  private request(body: Record<string, unknown> | null): Promise<SocialError | null> {
    const turn = this.queue.then(async () => {
      const code = this.lobby?.code;
      if (!body && !code) return null;
      const sent = Date.now();
      const answer = await (body ? ask('/api/lobby', body) : ask(`/api/lobby?code=${code ?? ''}`));
      const error = errorIn(answer);
      // The player has left while the answer was on its way.
      if (!body && this.lobby?.code !== code) return null;
      if (error === 'gone' && (!body || body.code === code)) this.forget();
      if (!error && typeof answer.code === 'string') this.read(answer as unknown as Answer, sent);
      return error;
    });
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  private read({ now, signals, ...lobby }: Answer, sent: number): void {
    const trip = Date.now() - sent;
    // The quickest answer tells the time best.
    if (trip <= this.bestTrip) [this.bestTrip, this.ahead] = [trip, now - (sent + trip / 2)];
    this.mesh.sync(lobby.me, lobby.members.map((m) => m.id).filter((id) => id !== lobby.me));
    for (const { from, data } of signals) void this.mesh.signal(from, data);
    this.wait(PACE[this.moment]);
    this.show({ ...lobby, linked: this.mesh.linked });
  }

  private show(lobby: Lobby | null): void {
    this.lobby = lobby;
    this.changed(lobby);
  }

  private wait(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.wait(PACE[this.moment]);
      void this.request(null);
    }, ms);
  }

  private forget(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.moment = 'lobby';
    this.lobby = null;
    this.mesh.close();
    this.changed(null);
  }
}

type Answer = Omit<Lobby, 'linked'> & { readonly now: number; readonly signals: readonly { readonly from: string; readonly data: string }[] };
