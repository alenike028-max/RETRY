import { type FormEvent, useEffect, useState } from 'react';
import { lockOnStage } from '../game/access';
import { CARS } from '../game/cars';
import type { SocialError } from '../online/party';
import { useGameStore } from '../state/store';
import { stageById } from '../world/customStage';
import { STAGES } from '../world/stages';
import { WEATHER_IDS } from '../world/weather';
import { NeedsAccount } from './Account';
import { useGame, useText } from './context';
import { formatTime } from './format';
import { Scene } from './Scene';
import { Choice } from './Settings';

/** Milliseconds between two looks at the friends: on their page, and on the title screen. */
const CLOSELY = 12_000;
const FROM_AFAR = 60_000;

function useFriends(every: number): void {
  const game = useGame();
  const id = useGameStore((s) => s.player?.id);
  useEffect(() => {
    if (!id) return;
    const look = (): void => void (document.hidden || game?.friends());
    look();
    const timer = window.setInterval(look, every);
    return () => window.clearInterval(timer);
  }, [game, id, every]);
}

/** Leads to the friends, with the number of those who are waiting for an answer. */
export function FriendsButton() {
  const text = useText();
  const game = useGame();
  const waiting = useGameStore((s) => (s.social?.asks.length ?? 0) + (s.social?.invites.length ?? 0));
  useFriends(FROM_AFAR);
  return (
    <button type="button" onClick={() => game?.openGarage('friends')}>
      {text.friends} {waiting > 0 && <span className="badge">{waiting}</span>}
    </button>
  );
}

export function Friends() {
  const player = useGameStore((s) => s.player);
  if (!player) return <div className="friends-page"><NeedsAccount /></div>;
  return (
    <div className="friends-page">
      <LobbyCard />
      <FriendList />
    </div>
  );
}

function LobbyCard() {
  const inside = useGameStore((s) => s.lobby !== null);
  return inside ? <Inside /> : <Outside />;
}

function Outside() {
  const { social: t } = useText();
  const game = useGame();
  const invites = useGameStore((s) => s.social?.invites);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<SocialError | null>(null);
  const attempt = async (what: Promise<SocialError | null> | undefined): Promise<void> => setProblem((await what) ?? null);
  const enter = (event: FormEvent): void => {
    event.preventDefault();
    void attempt(game?.joinLobby(code));
  };
  return (
    <section className="card pictured-card">
      <Scene spec={stageById('foresta')}>
        <h1>{t.lobby}</h1>
        <p>{t.none}</p>
      </Scene>
      {invites?.map((i) => (
        <p key={i.code} className="person">
          <span><strong>{i.name}</strong> {t.invites}</span>
          <button type="button" className="primary" onClick={() => void attempt(game?.joinLobby(i.code))}>{t.join}</button>
        </p>
      ))}
      <button type="button" className="primary" onClick={() => void attempt(game?.createLobby())}>{t.create}</button>
      <form className="inline-form" onSubmit={enter}>
        <input required value={code} maxLength={5} size={8} placeholder={t.code} aria-label={t.code} autoComplete="off" onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <button type="submit">{t.join}</button>
      </form>
      {problem && <p className="wrong" role="alert">{t.problem[problem]}</p>}
      <p className="quiet small">{t.direct}</p>
    </section>
  );
}

function Inside() {
  const text = useText();
  const { social: t } = text;
  const game = useGame();
  const lobby = useGameStore((s) => s.lobby);
  const profile = useGameStore((s) => s.profile);
  if (!lobby) return null;
  const { setup, members, me, host, linked } = lobby;
  const mine = host === me;
  const iAmReady = members.find((m) => m.id === me)?.ready === true;
  const others = members.filter((m) => m.id !== me);
  const canStart = others.length > 0 && others.every((m) => m.ready);
  const stages = STAGES.filter((s) => lockOnStage(profile, false, s.id) === null || s.id === setup.stage);
  return (
    <section className="card pictured-card">
      <Scene spec={stageById(setup.stage)}>
        <h1>{t.lobby} <span className="lobby-code">{lobby.code}</span></h1>
        <p>{stageById(setup.stage).name}, {text.weather[setup.weather].toLowerCase()}</p>
      </Scene>
      <ul className="people">
        {members.map((m) => (
          <li key={m.id} className="person">
            <span>
              <strong>{m.name}</strong> <small className="quiet">{CARS.find((c) => c.id === m.car)?.name}{m.id !== me && `, ${linked.includes(m.id) ? t.linked : t.linking}`}</small>
            </span>
            <em className={m.ready || m.id === host ? 'ready' : 'quiet'}>{m.id === host ? t.host : m.ready ? t.ready : t.notReady}</em>
          </li>
        ))}
      </ul>
      {mine ? (
        <>
          <h2>{text.stages}</h2>
          <div className="tiles">
            {stages.map((s) => (
              <button key={s.id} type="button" aria-pressed={s.id === setup.stage} onClick={() => game?.changeRace({ stage: s.id, weather: s.weather })}>
                <Scene spec={s} />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
          <h2>{text.conditions}</h2>
          <div className="options">
            {WEATHER_IDS.map((w) => (
              <button key={w} type="button" aria-pressed={w === setup.weather} onClick={() => game?.changeRace({ weather: w })}>{text.weather[w]}</button>
            ))}
          </div>
          <Choice label={t.race} value={setup.mode} options={[['together', t.modes.together], ['time', t.modes.time]]} onChange={(mode) => game?.changeRace({ mode })} />
          <Choice label={text.driving} value={setup.driving} options={[['arcade', text.modes.arcade], ['simcade', text.modes.simcade]]} onChange={(driving) => game?.changeRace({ driving })} />
        </>
      ) : (
        <p>
          <strong>{stageById(setup.stage).name}</strong>, {text.weather[setup.weather].toLowerCase()}, {t.modes[setup.mode].toLowerCase()}, {text.modes[setup.driving]}
        </p>
      )}
      <p className="quiet">{t.modeNote[setup.mode]}</p>
      {mine ? (
        <button type="button" className="primary" disabled={!canStart} onClick={() => void game?.crew.act({ action: 'start' })}>{t.start}</button>
      ) : (
        <button type="button" className={iAmReady ? '' : 'primary'} onClick={() => void game?.crew.act({ action: 'ready', ready: !iAmReady })}>{iAmReady ? t.unready : t.getReady}</button>
      )}
      <p className="quiet small">{mine ? (others.length === 0 ? t.needTwo : t.waitReady) : t.waitHost}</p>
      <button type="button" onClick={() => void game?.crew.leave()}>{t.leave}</button>
    </section>
  );
}

function FriendList() {
  const { social: t } = useText();
  const game = useGame();
  const social = useGameStore((s) => s.social);
  const members = useGameStore((s) => s.lobby?.members);
  const [name, setName] = useState('');
  const [news, setNews] = useState<SocialError | 'asked' | null>(null);
  const [invited, setInvited] = useState<readonly string[]>([]);
  useFriends(CLOSELY);
  const ask = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const failed = await game?.friends({ action: 'ask', name });
    setNews(failed ?? 'asked');
    if (!failed) setName('');
  };
  const invite = (id: string): void => {
    setInvited([...invited, id]);
    void game?.crew.act({ action: 'invite', id });
  };
  return (
    <section className="card">
      <h1>{t.list}</h1>
      <form className="inline-form" onSubmit={(e) => void ask(e)}>
        <input required value={name} minLength={2} maxLength={16} placeholder={t.name} aria-label={t.add} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        <button type="submit">{t.ask}</button>
      </form>
      {news && <p className={news === 'asked' ? 'quiet' : 'wrong'} role="status">{news === 'asked' ? t.asked : t.problem[news]}</p>}
      {social && social.asks.length > 0 && <h2>{t.requests}</h2>}
      {social?.asks.map((a) => (
        <p key={a.id} className="person">
          <strong>{a.name}</strong>
          <span>
            <button type="button" className="primary" onClick={() => void game?.friends({ action: 'accept', id: a.id })}>{t.accept}</button>
            <button type="button" onClick={() => void game?.friends({ action: 'refuse', id: a.id })}>{t.refuse}</button>
          </span>
        </p>
      ))}
      {social?.friends.length === 0 && <p className="quiet">{t.empty}</p>}
      <ul className="people">
        {social?.friends.map((f) => (
          <li key={f.id} className="person">
            <span><strong>{f.name}</strong> <small className={f.online ? 'ready' : 'quiet'}>{f.online ? t.online : t.offline}</small></span>
            <span>
              {members && !members.some((m) => m.id === f.id) && (
                <button type="button" disabled={invited.includes(f.id)} onClick={() => invite(f.id)}>{invited.includes(f.id) ? t.invited : t.invite}</button>
              )}
              <button type="button" className="quiet" onClick={() => void game?.friends({ action: 'remove', id: f.id })}>{t.remove}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Results of a live race. They fill up as the others arrive. */
export function Standings() {
  const { social: t } = useText();
  const lobby = useGameStore((s) => s.lobby);
  const race = useGameStore((s) => (s.event.kind === 'online' ? s.event.race : null));
  if (!race) return null;
  const rows = race.runners
    .map((r) => {
      const result = lobby?.members.find((m) => m.id === r.id)?.result;
      return { ...r, time: result?.round === race.round ? result.time : undefined };
    })
    // First those who have arrived, then those still on the road, then those who have retired.
    .sort((a, b) => (a.time ?? (a.time === undefined ? 1e6 : 1e7)) - (b.time ?? (b.time === undefined ? 1e6 : 1e7)));
  return (
    <section className="ranking">
      <h2>{t.standings}</h2>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id} aria-current={r.id === race.me || undefined}>
            <span className="place">{typeof r.time === 'number' ? i + 1 : ''}</span>
            <span className="who"><strong>{r.name}</strong><small>{CARS.find((c) => c.id === r.car)?.name}</small></span>
            <span className="time">{r.time === undefined ? t.racing : r.time === null ? t.retired : formatTime(r.time)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
