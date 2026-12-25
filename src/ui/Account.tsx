import { type FormEvent, useState } from 'react';
import { type Lock, newlyOpen, progressOf } from '../game/access';
import { type AccountError, deleteAccount, login, register } from '../online/account';
import { loadSave, writeSave } from '../state/profile';
import { useGameStore } from '../state/store';
import { useGame, useText } from './context';

type Way = 'login' | 'register';

/** The first screen: play without an account, sign in, or create an account. */
export function Gate() {
  const { gate } = useText();
  const game = useGame();
  const [way, setWay] = useState<Way | null>(null);
  if (way) return <AccountForm key={way} way={way} onBack={() => setWay(null)} onSwitch={() => setWay(way === 'login' ? 'register' : 'login')} />;
  return (
    <nav className="gate">
      <button type="button" onClick={() => void game?.enter(null, null)}>
        <strong>{gate.offline[0]}</strong>
        <span>{gate.offline[1]}</span>
      </button>
      <button type="button" onClick={() => setWay('login')}>
        <strong>{gate.login[0]}</strong>
        <span>{gate.login[1]}</span>
      </button>
      <button type="button" className="primary" onClick={() => setWay('register')}>
        <strong>{gate.register[0]}</strong>
        <span>{gate.register[1]}</span>
      </button>
    </nav>
  );
}

const FIELD_OF: Readonly<Partial<Record<AccountError, 'email' | 'password' | 'name'>>> = { email: 'email', emailTaken: 'email', password: 'password', name: 'name', nameTaken: 'name' };

function AccountForm({ way, onBack, onSwitch }: { way: Way; onBack: () => void; onSwitch: () => void }) {
  const { accounts: t, gate, back } = useText();
  const game = useGame();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [shown, setShown] = useState(false);
  const [problem, setProblem] = useState<AccountError | null>(null);
  const [waiting, setWaiting] = useState(false);
  const joining = way === 'register';
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (waiting) return;
    setWaiting(true);
    setProblem(null);
    const entry = await (joining ? register(email, password, name, writeSave(loadSave(null).profile)) : login(email, password));
    if ('error' in entry) {
      setProblem(entry.error);
      setWaiting(false);
      return;
    }
    await game?.enter(entry.player, entry.save);
  };
  const wrong = problem && (FIELD_OF[problem] ?? 'form');
  const note = (field: string, text: string) => (
    <small id={`account-${field}-note`} className={wrong === field ? 'wrong' : 'quiet'}>
      {wrong === field && problem ? t.problem[problem] : text}
    </small>
  );
  return (
    <form className="account-form" onSubmit={(e) => void submit(e)}>
      <h2>{gate[way][0]}</h2>
      {joining && (
        <label>
          {t.name}
          <input autoFocus required value={name} maxLength={16} autoComplete="username" aria-invalid={wrong === 'name'} aria-describedby="account-name-note" onChange={(e) => setName(e.target.value)} />
          {note('name', t.nameNote)}
        </label>
      )}
      <label>
        {t.email}
        <input autoFocus={!joining} required type="email" value={email} maxLength={254} autoComplete="email" aria-invalid={wrong === 'email'} aria-describedby="account-email-note" onChange={(e) => setEmail(e.target.value)} />
        {note('email', '')}
      </label>
      <label>
        {t.password}
        <span className="secret">
          <input required type={shown ? 'text' : 'password'} value={password} minLength={joining ? 8 : 1} maxLength={128} autoComplete={joining ? 'new-password' : 'current-password'} aria-invalid={wrong === 'password'} aria-describedby="account-password-note" onChange={(e) => setPassword(e.target.value)} />
          <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? t.hide : t.show}</button>
        </span>
        {note('password', joining ? t.passwordNote : '')}
      </label>
      {wrong === 'form' && <p className="wrong" role="alert">{t.problem[problem ?? 'offline']}</p>}
      <button type="submit" className="primary" disabled={waiting}>
        {waiting ? t.wait : gate[way][0]}
      </button>
      {joining && <p className="quiet small">{t.keeps} {t.privacy} {t.forgot}</p>}
      <p className="other-way">
        <button type="button" onClick={onBack}>{back}</button>
        <button type="button" onClick={onSwitch}>{gate[joining ? 'login' : 'register'][0]}</button>
      </p>
    </form>
  );
}

/** Name and level, at the top right of the title screen. */
export function PlayerCard() {
  const { accounts: t } = useText();
  const game = useGame();
  const player = useGameStore((s) => s.player);
  const profile = useGameStore((s) => s.profile);
  const { level, part } = progressOf(profile);
  return (
    <button type="button" className="player-card" onClick={() => game?.openPanel('account')}>
      <strong>{player?.name ?? t.guest}</strong>
      {player && <span>{t.level} {level}</span>}
      {player && <i style={{ transform: `scaleX(${String(part)})` }} />}
    </button>
  );
}

/** What stands on something that is not open yet. */
export function LockNote({ lock }: { lock: Lock }) {
  const { accounts: t } = useText();
  if (lock === null) return null;
  return <small className="lock">{lock === 'account' ? t.needsAccount : `${t.atLevel} ${String(lock)}`}</small>;
}

/** Shown in the results after reaching a level. */
export function LevelUp() {
  const { accounts: t } = useText();
  const level = useGameStore((s) => s.levelUp);
  if (level === null) return null;
  const opened = newlyOpen(level);
  return (
    <p className="record">
      {t.levelUp} {level}
      {opened.length > 0 && `. ${t.unlocked}: ${opened.join(', ')}`}
    </p>
  );
}

/** In place of what guests cannot use. */
export function NeedsAccount() {
  const { accounts: t, gate } = useText();
  const game = useGame();
  return (
    <section className="card">
      <h1>{t.more}</h1>
      <p>{t.moreNote}</p>
      <button type="button" className="primary" onClick={() => void game?.signOut()}>
        {gate.register[0]} / {gate.login[0]}
      </button>
    </section>
  );
}

export function AccountPage() {
  const { accounts: t } = useText();
  const game = useGame();
  const player = useGameStore((s) => s.player);
  const profile = useGameStore((s) => s.profile);
  if (!player) return <NeedsAccount />;
  const { level, xp, missing, part } = progressOf(profile);
  const next = Array.from({ length: 12 }, (_, i) => level + 1 + i).map((n) => [n, newlyOpen(n)] as const).filter(([, names]) => names.length > 0);
  return (
    <div className="account-page">
      <h1>{player.name}</h1>
      <p>{t.level} <strong>{level}</strong></p>
      <progress max={1} value={part} aria-label={t.toNext} />
      <p className="quiet">{missing} {t.toNext} ({xp})</p>
      {next.length > 0 && (
        <ul>
          {next.map(([n, names]) => (
            <li key={n}>
              <span className="quiet">{t.level} {n}</span> {names.join(', ')}
            </li>
          ))}
        </ul>
      )}
      <p className="quiet">{t.saved}</p>
      <button type="button" onClick={() => void game?.signOut()}>{t.logout}</button>
      <Removal />
    </div>
  );
}

function Removal() {
  const { accounts: t } = useText();
  const game = useGame();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<AccountError | null>(null);
  if (!open) return <button type="button" className="quiet" onClick={() => setOpen(true)}>{t.remove}</button>;
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const failed = await deleteAccount(password);
    if (failed) setProblem(failed);
    else await game?.signOut(true);
  };
  return (
    <form className="account-form" onSubmit={(e) => void submit(e)}>
      <label>
        {t.removeNote}
        <input autoFocus required type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
      </label>
      {problem && <p className="wrong" role="alert">{t.problem[problem]}</p>}
      <button type="submit">{t.remove}</button>
    </form>
  );
}
