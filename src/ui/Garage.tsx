import { type CSSProperties, useState } from 'react';
import { carById, CARS, CHASSIS, CHASSIS_RANGE, GRAPHICS, LONGEST_NAME, MAX_LEVEL, OPENINGS, PAINTS, type PresetId, presetOf, PRESETS, RIM_COLORS, RIM_STYLES, statsFor, UPGRADES } from '../game/cars';
import { lockOnCar, lockOnStage } from '../game/access';
import { isOpen, PRIZES } from '../game/awards';
import { bestKey } from '../game/bestKey';
import { LAMPS_PRICE, priceOf } from '../game/economy';
import { FREE } from '../game/event';
import type { WeatherChoice } from '../state/profile';
import { useGameStore } from '../state/store';
import { isCustom, newPlan, stageById } from '../world/customStage';
import { OPEN_WORLD, STAGES, type StageSpec, weatherOn } from '../world/stages';
import { WEATHER_IDS } from '../world/weather';
import { useGame, useText } from './context';
import { formatTime } from './format';
import { StageRanking } from './Leaderboard';
import { codeOf, CUSTOM } from '../../server/stageCode';
import { LockNote } from './Account';
import { Career } from './Career';
import { Friends } from './Friends';
import { StageBuilder } from './StageBuilder';
import { Scene } from './Scene';
import { Choice } from './Settings';
import { Tyres } from './Tyres';
import { forecastFor } from '../game/forecast';
import { StageMap, useStageShape } from './StageMap';

const ALL_STAGES = [...STAGES, OPEN_WORLD];

export function Garage() {
  const text = useText();
  const game = useGame();
  const tab = useGameStore((s) => s.tab);
  const credits = useGameStore((s) => s.profile.credits);
  return (
    <main className={`garage ${tab}`}>
      <header>
        <button type="button" className="esc" onClick={() => game?.closeGarage()}>
          <kbd>Esc</kbd> {text.back}
        </button>
        <div role="tablist" className="tabs">
          {(['cars', 'stages', 'career', 'friends'] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => game?.openGarage(id)}>
              {text[id]}
            </button>
          ))}
        </div>
        <p className="wallet">
          {credits.toLocaleString()} {text.creditsUnit}
        </p>
      </header>
      {tab === 'cars' ? <Cars /> : tab === 'stages' ? <Stages /> : tab === 'career' ? <Career /> : <Friends />}
      <footer>
        {tab === 'cars' && <Picker />}
        {(tab === 'cars' || tab === 'stages') && (
          <button type="button" className="primary play" onClick={() => void game?.play(FREE)}>
            {text.play}
          </button>
        )}
      </footer>
    </main>
  );
}

const PARTS = ['upgrades', 'chassis', 'look'] as const;
type Part = (typeof PARTS)[number];
/** The part of the workshop open last. */
let lastPart: Part = 'upgrades';

function Cars() {
  const text = useText();
  const game = useGame();
  const id = useGameStore((s) => s.profile.car);
  const setup = useGameStore((s) => s.profile.setups[s.profile.car]);
  const owned = useGameStore((s) => s.profile.owned[s.profile.car]);
  const credits = useGameStore((s) => s.profile.credits);
  const lamps = useGameStore((s) => s.profile.lamps.includes(s.profile.car));
  const parked = useGameStore((s) => s.parked);
  const missing = useGameStore((s) => s.missing.includes(s.profile.car));
  const [part, setPart] = useState(lastPart);
  const car = carById(id);
  const stats = statsFor(car, setup);
  // The car built from code is one solid piece.
  const opens = car.model !== undefined && !missing;
  return (
    <div className="cars-page">
      <div className="car-name" key={id}>
        <h1>{car.name}</h1>
        <dl className="figures">
          {([[stats.power, 'CV'], [stats.weight, 'kg'], [stats.topSpeed, 'km/h']] as const).map(([value, unit]) => (
            <div key={unit}>
              <dt>{unit}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {missing && <p className="quiet">{text.standIn}</p>}
        <div className="touch">
          <button type="button" aria-pressed={parked.lights} onClick={() => game?.toggleParkedLights()}>
            {text.boxLights}
          </button>
          {opens && OPENINGS.map((o) => (
            <button key={o} type="button" aria-pressed={parked.open.includes(o)} onClick={() => game?.toggleOpening(o)}>
              {text.opening[o]}
            </button>
          ))}
        </div>
        {opens && <p className="quiet small">{text.touchHint}</p>}
      </div>
      <aside className="spec">
        <dl className="bars">
          {(['speed', 'acceleration', 'braking', 'handling'] as const).map((k) => (
            <div key={k}>
              <dt>{text.stats[k]}</dt>
              <dd style={{ '--v': stats[k] } as CSSProperties}>
                <span className="sr">{Math.round(stats[k] * 100)}%</span>
              </dd>
            </div>
          ))}
        </dl>
        <div role="tablist" className="tabs parts">
          {PARTS.map((p) => (
            <button key={p} type="button" role="tab" aria-selected={part === p} onClick={() => setPart((lastPart = p))}>
              {text.carPart[p]}
            </button>
          ))}
        </div>
        {part === 'upgrades' && (
          <>
              <ul className="upgrades">
                {UPGRADES.map((u) => (
                  <li key={u}>
                    <span>
                      {text.upgrade[u]}
                      {owned[u] < MAX_LEVEL && <small> {priceOf(u, owned[u] + 1)}</small>}
                    </span>
                    {Array.from({ length: MAX_LEVEL }, (_, i) => i + 1).map((level) => (
                      <button
                        key={level}
                        type="button"
                        className={setup.levels[u] >= level ? 'on' : level <= owned[u] ? 'owned' : level === owned[u] + 1 && credits >= priceOf(u, level) ? 'offer' : ''}
                        aria-label={`${text.upgrade[u]}, ${text.level} ${level}${level > owned[u] ? `, ${priceOf(u, level)} ${text.creditsUnit}` : ''}`}
                        title={level > owned[u] ? `${text.buy}: ${priceOf(u, level)} ${text.creditsUnit}` : undefined}
                        aria-pressed={setup.levels[u] >= level}
                        disabled={level > owned[u] + 1 || (level > owned[u] && credits < priceOf(u, level))}
                        // Clicking the current level takes it off again.
                        onClick={() => (level > owned[u] ? game?.buy(u) : game?.changeSetup({ levels: { ...setup.levels, [u]: setup.levels[u] === level ? level - 1 : level } }))}
                      />
                    ))}
                  </li>
                ))}
              </ul>
              <p className="quiet small">{text.upgradeNote}</p>
              <h2>{text.lamps}</h2>
              <div className="options">
                {lamps ? (
                  <button type="button" aria-pressed={setup.lamps} onClick={() => game?.changeSetup({ lamps: !setup.lamps })}>
                    {setup.lamps ? text.lampsOn : text.lampsOff}
                  </button>
                ) : (
                  <button type="button" disabled={credits < LAMPS_PRICE} onClick={() => game?.buyLamps()}>
                    {text.buy}: {LAMPS_PRICE} {text.creditsUnit}
                  </button>
                )}
              </div>
              <p className="quiet small">{text.lampsNote}</p>
          </>
        )}
        {part === 'chassis' && <ChassisSetup />}
        {part === 'look' && (
          <>
              <h2>{text.paint}</h2>
              <div className="swatches">
                <button type="button" className="livery" aria-pressed={setup.paint === null} onClick={() => game?.changeSetup({ paint: null })}>
                  {text.livery}
                </button>
                {PAINTS.map((c) => (
                  <Swatch key={c} color={c} on={setup.paint === c} label={text.paint} pick={() => game?.changeSetup({ paint: c })} />
                ))}
                <input
                  type="color" aria-label={text.customColor} title={text.customColor} value={setup.paint ?? '#ff5a2b'}
                  onChange={(e) => game?.changeSetup({ paint: e.target.value })}
                />
              </div>
              <h2>{text.decals}</h2>
              <div className="decals">
                <label>
                  {text.raceNumber}
                  <input
                    type="text" inputMode="numeric" maxLength={3} value={setup.number ?? ''} placeholder="–"
                    onChange={(e) => game?.changeSetup({ number: Number(e.target.value.replace(/\D/g, '')) || null })}
                  />
                </label>
                <label>
                  {text.doorName}
                  <input type="text" maxLength={LONGEST_NAME} value={setup.name} placeholder="–" onChange={(e) => game?.changeSetup({ name: e.target.value })} />
                </label>
              </div>
              <div className="options">
                {GRAPHICS.map((g) => (
                  <Extra key={g} item={g} on={setup.graphic === g} label={text.decalStyle[g]} pick={() => game?.changeSetup({ graphic: g })} />
                ))}
              </div>
              {(setup.graphic !== 'none' || setup.name !== '') && (
                <div className="swatches">
                  {PAINTS.map((c) => (
                    <Swatch key={c} color={c} on={setup.accent === c} label={text.accent} pick={() => game?.changeSetup({ accent: c })} />
                  ))}
                  <input type="color" aria-label={text.accent} title={text.accent} value={setup.accent} onChange={(e) => game?.changeSetup({ accent: e.target.value })} />
                </div>
              )}
              <h2>{text.rims}</h2>
              <div className="options">
                {RIM_STYLES.map((r) => (
                  <Extra key={r} item={r} on={setup.rims === r} label={text.rim[r]} pick={() => game?.changeSetup({ rims: r })} />
                ))}
              </div>
              {setup.rims !== 'original' && (
                <div className="swatches">
                  {RIM_COLORS.map((c) => (
                    <Swatch key={c} color={c} on={setup.rimColor === c} label={text.rimColor} pick={() => game?.changeSetup({ rimColor: c })} />
                  ))}
                </div>
              )}
          </>
        )}
      </aside>
    </div>
  );
}

/** A rim or graphic. Prizes stay locked until their award is won. */
function Extra({ item, on, label, pick }: { item: string; on: boolean; label: string; pick: () => void }) {
  const text = useText();
  const open = useGameStore((s) => isOpen(item, s.profile.awards));
  const prize = PRIZES.find((p) => p.item === item);
  return (
    <button type="button" aria-pressed={on} disabled={!open && !on} title={!open && prize ? `${text.unlockWith} “${text.award[prize.award][0]}”` : undefined} onClick={pick}>
      {open ? label : `${label} 🔒`}
    </button>
  );
}

function ChassisSetup() {
  const text = useText();
  const game = useGame();
  const chassis = useGameStore((s) => s.profile.setups[s.profile.car].chassis);
  const preset = presetOf(chassis);
  return (
    <>
      <h2>{text.chassis}</h2>
      <div className="options">
        {(Object.keys(PRESETS) as PresetId[]).map((id) => (
          <button key={id} type="button" aria-pressed={preset === id} onClick={() => game?.changeSetup({ chassis: PRESETS[id] })}>
            {text.preset[id]}
          </button>
        ))}
        {preset === null && <span className="quiet own">{text.ownPreset}</span>}
      </div>
      <div className="chassis">
        {CHASSIS.map((c) => {
          const [name = '', low = '', high = ''] = text.chassisPart[c];
          const ends = `${low} – ${high}`;
          return (
            <label key={c}>
              <span>{name}</span>
              <input
                type="range" min={-CHASSIS_RANGE} max={CHASSIS_RANGE} step={1} value={chassis[c]} aria-label={`${name}: ${ends}`}
                onChange={(e) => game?.changeSetup({ chassis: { ...chassis, [c]: Number(e.target.value) } })}
              />
              <small>
                <span>{low}</span>
                <span>{high}</span>
              </small>
            </label>
          );
        })}
      </div>
      <p className="quiet small">{text.chassisNote}</p>
    </>
  );
}

function Picker() {
  const text = useText();
  const game = useGame();
  const profile = useGameStore((s) => s.profile);
  const guest = useGameStore((s) => s.player === null);
  const id = profile.car;
  const open = CARS.filter((c) => lockOnCar(profile, guest, c.id) === null);
  const go = (step: number): void => {
    const next = open[(open.findIndex((c) => c.id === id) + step + open.length) % open.length];
    if (next) game?.chooseCar(next.id);
  };
  return (
    <nav className="picker" aria-label={text.cars}>
      <button type="button" className="step" aria-label={text.previous} onClick={() => go(-1)}>‹</button>
      <div className="strip">
        {CARS.map((c) => {
          const lock = lockOnCar(profile, guest, c.id);
          return (
            <button key={c.id} type="button" aria-pressed={c.id === id} disabled={lock !== null} onClick={() => game?.chooseCar(c.id)}>
              <div className="scene" style={{ backgroundImage: `url(/scenes/car-${c.id}.webp)` }} />
              <strong>{c.name}</strong>
              <LockNote lock={lock} />
            </button>
          );
        })}
      </div>
      <button type="button" className="step" aria-label={text.next} onClick={() => go(1)}>›</button>
    </nav>
  );
}

function Swatch({ color, on, label, pick }: { color: string; on: boolean; label: string; pick: () => void }) {
  return <button type="button" className="swatch" style={{ background: color }} aria-label={`${label} ${color}`} aria-pressed={on} onClick={pick} />;
}

function Stages() {
  const text = useText();
  const game = useGame();
  const profile = useGameStore((s) => s.profile);
  const guest = useGameStore((s) => s.player === null);
  const inRun = useGameStore((s) => s.inRun);
  const stage = stageById(profile.stage);
  const open = stage.endless === true;
  const custom = isCustom(stage.id);
  const outlook = useGameStore((s) => s.outlook);
  const sky = profile.weather === 'random' ? null : weatherOn(stage, profile.weather);
  const weathers: readonly WeatherChoice[] = [...WEATHER_IDS, 'random'];
  return (
    <div className="stages-page">
      <ul className="stage-list">
        {ALL_STAGES.map((s) => [s, lockOnStage(profile, guest, s.id)] as const).map(([s, lock]) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={lock !== null}
              aria-pressed={s.id === stage.id}
              onClick={() => game?.chooseStage(s.id, s.endless ? 'random' : s.weather)}
            >
              <Scene spec={s} className="glimpse" />
              <strong>{s.name}</strong>
              <span>{s.location}</span>
              <em>{lock !== null ? <LockNote lock={lock} /> : s.endless ? '∞' : `${(s.length / 1000).toLocaleString(profile.language, { minimumFractionDigits: 1 })} km`}</em>
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            aria-pressed={custom}
            disabled={guest}
            onClick={() => custom || game?.editStage(profile.myStages[0] ?? codeOf(newPlan(Math.random)))}
          >
            <Scene spec={custom ? stage : stageById(CUSTOM + (profile.myStages[0] ?? ''))} className="glimpse" />
            <strong>{text.myStage}</strong>
            <span>{text.myStageNote}</span>
            <em>{guest ? <LockNote lock="account" /> : '+'}</em>
          </button>
        </li>
      </ul>
      <section className="stage-detail">
        <Scene spec={stage} className="stage-view" key={stage.id}>
          <h1>{stage.name}</h1>
          {!custom && <p>{stage.location}</p>}
          {open ? <p>{text.openWorld}</p> : <StageFacts spec={stage} />}
        </Scene>
        {custom && <StageBuilder code={stage.location} />}
        <div className="stage-options">
          <div>
            <h2>{text.conditions}</h2>
            <div className="options">
              {weathers.map((w) => (
                <button key={w} type="button" aria-pressed={profile.weather === w} onClick={() => game?.chooseStage(stage.id, w)}>
                  {text.weather[w]}
                </button>
              ))}
          </div>
            {!open && (
              <Choice
                label={text.changing}
                value={profile.changing ? 'on' : 'off'}
                options={[['on', text.yes], ['off', text.no]]}
                onChange={(v) => game?.setChanging(v === 'on')}
              />
            )}
            <Tyres spec={stage} weather={open ? null : sky} forecast={profile.changing && !open && sky ? forecastFor(stage, sky, outlook) : null} />
          </div>
          <div>
            <Choice
              label={text.driving}
              value={profile.mode}
              options={[['arcade', text.modes.arcade], ['simcade', text.modes.simcade]]}
              onChange={(mode) => game?.changeSettings({ mode })}
            />
            <Choice
              label={text.gearbox}
              value={profile.automatic ? 'auto' : 'manual'}
              options={[['auto', text.automatic], ['manual', text.manual]]}
              onChange={(v) => game?.changeSettings({ automatic: v === 'auto' })}
            />
            {!open && (
              <Choice
                label={text.ghost}
                value={profile.ghost}
                options={[['own', text.ghosts.own], ['leader', text.ghosts.leader], ['off', text.ghosts.off]]}
                onChange={(ghost) => game?.changeSettings({ ghost })}
              />
            )}
            {inRun && <p className="quiet restarts">{text.restarts}</p>}
          </div>
        </div>
      </section>
      <div className="stage-side">
        <div className="card">
          <StageMap spec={stage} />
        </div>
      {!open && !profile.changing && profile.weather !== 'random' && <StageRanking stage={stage.id} weather={profile.weather} mode={profile.mode} />}
      </div>
    </div>
  );
}

function StageFacts({ spec }: { spec: StageSpec }) {
  const text = useText();
  const weather = useGameStore((s) => s.profile.weather);
  const best = useGameStore((s) => s.profile.bests[bestKey(spec.id, weather, s.profile.changing)]);
  const { bends } = useStageShape(spec);
  const surfaces = [...new Set(spec.surfaces.map(([, s]) => text.surfaces[s]))].join(', ');
  return (
    <p className="facts">
      <span>{surfaces}</span>
      <span>
        {text.bends}: {bends}
      </span>
      <span>
        {text.best}: {best ? formatTime(best) : text.none}
      </span>
    </p>
  );
}
