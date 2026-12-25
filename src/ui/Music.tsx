import { type DragEvent, useRef, useState } from 'react';
import { addToPlaylist, createPlaylist, deletePlaylist, moveTrack, removeFromPlaylist, renamePlaylist, type Track } from '../music/library';
import { listTracks, stationOf, STATIONS } from '../music/stations';
import { useMusicStore } from '../state/music';
import { useGameStore } from '../state/store';
import { useGame, useText } from './context';
import { formatLength } from './format';

const ICONS = {
  play: 'M7 4.5V19.5L19.5 12Z',
  pause: 'M6.5 5H10V19H6.5ZM14 5H17.5V19H14Z',
  next: 'M5 5V19L15.5 12ZM16.5 5H19V19H16.5Z',
  previous: 'M19 5V19L8.5 12ZM5 5H7.5V19H5Z',
  up: 'M12 7L19 16H5Z',
  down: 'M12 17L5 8H19Z',
  remove: 'M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4Z',
  radio: 'M18.5 3L8.2 7H20V20H4V7.2L17.8 1.6ZM8.5 10.5A3.5 3.5 0 1 0 8.5 17.5A3.5 3.5 0 1 0 8.5 10.5ZM14 11V12.8H18V11ZM14 15V16.8H18V15Z',
  note: 'M9 4.5L19 2.5V15.6A3 3 0 1 1 17 12.8V7L11 8.2V18.6A3 3 0 1 1 9 15.8Z',
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

function useCurrent(): Track | undefined {
  const list = useGameStore((s) => s.profile.playlist);
  return useMusicStore((s) => listTracks(s.library, list).find((t) => t.id === s.current));
}

/** Lies over the station's icon, which stays when the picture is missing. */
function Art({ url }: { url: string }) {
  return <img src={url} alt="" loading="lazy" onError={(e) => (e.currentTarget.hidden = true)} />;
}

function Cover({ track }: { track: Track | undefined }) {
  const url = useMusicStore((s) => (track ? s.covers[track.id] : undefined));
  const station = stationOf(useGameStore((s) => s.profile.playlist));
  if (track?.stream) {
    return (
      <div className={`cover-art station ${station?.name ?? ''}`}>
        <Icon name="radio" />
        <Art key={track.id} url={track.stream.cover} />
      </div>
    );
  }
  return <div className="cover-art">{url ? <img src={url} alt="" /> : <Icon name="note" />}</div>;
}

function Transport() {
  const text = useText();
  const music = useGame()?.music;
  const playing = useMusicStore((s) => s.playing);
  return (
    <div className="transport">
      <button type="button" aria-label={text.binding.musicPrevious} onClick={() => void music?.skip(-1)}>
        <Icon name="previous" />
      </button>
      <button type="button" className="main" aria-label={playing ? text.pauseMusic : text.playMusic} onClick={() => music?.toggle()}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <button type="button" aria-label={text.binding.musicNext} onClick={() => void music?.skip(1)}>
        <Icon name="next" />
      </button>
    </div>
  );
}

/** Card beside the road while driving. Hidden until there is something to play. */
export function NowPlaying() {
  const track = useCurrent();
  const progress = useMusicStore((s) => (track?.duration ? s.position / track.duration : 0));
  if (!track) return null;
  return (
    // Keeps focus off the buttons, so the handbrake key cannot press them.
    <aside className="now-playing" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
      <Cover track={track} />
      <strong>{track.title}</strong>
      <span className="quiet">{track.artist}</span>
      <i style={{ transform: `scaleX(${Math.min(progress, 1)})` }} />
      <Transport />
    </aside>
  );
}

/** Music tab of the settings: player, playlists, and tracks. */
export function MusicPage() {
  const text = useText();
  const music = useGame()?.music;
  const picker = useRef<HTMLInputElement>(null);
  const { library, current, importing, problem, rejected } = useMusicStore();
  const active = useGameStore((s) => s.profile.playlist);
  const [shown, setShown] = useState(active);
  const [choosing, setChoosing] = useState(false);
  const [name, setName] = useState('');
  const [sure, setSure] = useState(false);
  const [over, setOver] = useState(false);
  const playlist = library.playlists.find((p) => p.id === shown);
  const station = stationOf(shown);
  /** Where new files go. Stations cannot be changed. */
  const list = playlist?.id ?? null;
  const picking = choosing && playlist !== undefined;
  const rows = picking ? library.tracks : listTracks(library, station?.id ?? list);

  const show = (id: string | null): void => {
    setShown(id);
    setChoosing(false);
    setSure(false);
  };
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    setOver(false);
    if (station) show(null);
    void music?.import([...e.dataTransfer.files], list);
  };

  return (
    <div
      className={over ? 'music over' : 'music'}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <Player />
      <nav className="playlists" aria-label={text.playlists}>
        <h3>{text.radio}</h3>
        {STATIONS.map((s) => (
          <button key={s.id} type="button" aria-pressed={station === s} onClick={() => show(s.id)}>
            {text.station[s.name]} <span>{s.tracks.length}</span>
          </button>
        ))}
        <h3>{text.playlists}</h3>
        <button type="button" aria-pressed={!station && list === null} onClick={() => show(null)}>
          {text.allTracks} <span>{library.tracks.length}</span>
        </button>
        {library.playlists.map((p) => (
          <button key={p.id} type="button" aria-pressed={list === p.id} onClick={() => show(p.id)}>
            {p.name} <span>{p.tracks.length}</span>
          </button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            const id = crypto.randomUUID();
            music?.edit((l) => createPlaylist(l, id, name));
            setName('');
            show(id);
          }}
        >
          <input value={name} maxLength={40} placeholder={text.newPlaylist} aria-label={text.newPlaylist} onChange={(e) => setName(e.target.value)} />
          <button type="submit" aria-label={text.createPlaylist}>
            +
          </button>
        </form>
      </nav>
      <section className="tracks">
        <header>
          {playlist ? (
            <input
              key={playlist.id}
              defaultValue={playlist.name}
              maxLength={40}
              aria-label={text.playlistName}
              onBlur={(e) => {
                const { value } = e.target;
                music?.edit((l) => renamePlaylist(l, playlist.id, value));
                if (!value.trim()) e.target.value = playlist.name;
              }}
            />
          ) : (
            <h3>{station ? `${text.radio} ${text.station[station.name]}` : text.allTracks}</h3>
          )}
          {playlist && (
            <>
              <button type="button" aria-pressed={picking} onClick={() => setChoosing(!picking)}>
                {picking ? text.done : text.chooseTracks}
              </button>
              <button
                type="button"
                onBlur={() => setSure(false)}
                onClick={() => {
                  if (!sure) return setSure(true);
                  music?.edit((l) => deletePlaylist(l, playlist.id));
                  show(null);
                }}
              >
                {sure ? text.confirmDelete : text.deletePlaylist}
              </button>
            </>
          )}
          {station ? (
            <button type="button" className="primary" onClick={() => music?.playFrom(station.id)}>
              {text.listen}
            </button>
          ) : (
            <button type="button" className="primary" disabled={importing !== null} onClick={() => picker.current?.click()}>
              {importing ? `${importing.done} / ${importing.total}` : text.addFiles}
            </button>
          )}
          <input
            ref={picker}
            type="file"
            accept="audio/*,.flac,.m4a,.opus"
            multiple
            hidden
            onChange={(e) => {
              void music?.import([...(e.target.files ?? [])], list);
              e.target.value = '';
            }}
          />
        </header>
        {problem && (
          <p role="alert" className="problem">
            {text.musicProblem[problem]}
            {problem === 'format' && ` (${rejected})`}
          </p>
        )}
        {rows.length === 0 && <p className="quiet empty-list">{library.tracks.length === 0 ? text.noMusic : text.emptyPlaylist}</p>}
        <ol>
          {rows.map((t, i) => {
            const included = playlist?.tracks.includes(t.id) ?? false;
            const pick = (): void => {
              if (!picking) return music?.playFrom(station?.id ?? list, t.id);
              music?.edit((l) => (included ? removeFromPlaylist : addToPlaylist)(l, playlist.id, t.id));
            };
            return (
              <li key={t.id} className={!picking && t.id === current ? 'current' : ''}>
                <button type="button" className={t.stream ? 'track pictured' : 'track'} aria-pressed={picking ? included : undefined} onClick={pick}>
                  <span className="mark">{picking ? (included ? '✓' : '+') : i + 1}</span>
                  {t.stream && (
                    <span className="thumb">
                      <Art url={t.stream.cover} />
                    </span>
                  )}
                  <strong>{t.title}</strong>
                  <span>{t.artist}</span>
                  <span>{formatLength(t.duration)}</span>
                </button>
                {t.stream && (
                  <a href={t.stream.page} target="_blank" rel="noreferrer">
                    {t.stream.licence}
                  </a>
                )}
                {!picking && !station && (
                  <>
                    <button type="button" disabled={i === 0} aria-label={`${text.moveUp}: ${t.title}`} onClick={() => music?.edit((l) => moveTrack(l, list, t.id, -1))}>
                      <Icon name="up" />
                    </button>
                    <button type="button" disabled={i === rows.length - 1} aria-label={`${text.moveDown}: ${t.title}`} onClick={() => music?.edit((l) => moveTrack(l, list, t.id, 1))}>
                      <Icon name="down" />
                    </button>
                    <button
                      type="button"
                      title={playlist ? text.takeOut : text.removeTrack}
                      aria-label={`${playlist ? text.takeOut : text.removeTrack}: ${t.title}`}
                      onClick={() => (playlist ? music?.edit((l) => removeFromPlaylist(l, playlist.id, t.id)) : music?.remove(t.id))}
                    >
                      <Icon name="remove" />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      <p className="quiet privacy">{station ? text.radioFrom : text.musicPrivacy}</p>
    </div>
  );
}

function Player() {
  const text = useText();
  const music = useGame()?.music;
  const track = useCurrent();
  const position = useMusicStore((s) => Math.floor(s.position));
  const volume = useGameStore((s) => s.profile.musicVolume);
  const shuffle = useGameStore((s) => s.profile.shuffle);
  return (
    <div className="player">
      <Cover track={track} />
      <div className="title-line">
        <strong>{track?.title ?? text.nothingPlaying}</strong>
        <span className="quiet">{track?.artist}</span>
      </div>
      <Transport />
      <label className="seek">
        <span>{formatLength(position)}</span>
        <input
          type="range" min={0} max={Math.max(1, Math.floor(track?.duration ?? 0))} value={position} disabled={!track}
          aria-label={text.position} aria-valuetext={formatLength(position)}
          onChange={(e) => music?.seek(Number(e.target.value))}
        />
        <span>{formatLength(track?.duration ?? 0)}</span>
      </label>
      <button type="button" aria-pressed={shuffle} onClick={() => music?.setShuffle(!shuffle)}>
        {text.shuffle}
      </button>
      <label className="seek">
        <span>{text.volume}</span>
        <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => music?.setVolume(Number(e.target.value))} />
      </label>
    </div>
  );
}
