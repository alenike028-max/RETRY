import { type FormEvent, useState } from 'react';
import { codeOf, CUSTOM, parseCode, type StagePlan } from '../../server/stageCode';
import { useGameStore } from '../state/store';
import { newPlan, stageById } from '../world/customStage';
import { useGame, useText } from './context';

const LENGTHS = [2, 3, 4, 5, 6, 8, 10];

/** Settings of a stage of the player's own, and the code to share it. */
export function StageBuilder({ code }: { code: string }) {
  const text = useText();
  const game = useGame();
  const recent = useGameStore((s) => s.profile.myStages);
  const plan = parseCode(code);
  if (!plan) return null;
  const words = text.builder;
  const change = (part: Partial<StagePlan>): void => game?.editStage(codeOf({ ...plan, ...part }));
  const row = (label: string, part: keyof StagePlan, options: readonly (readonly [number, string])[]) => (
    <div>
      <h2>{label}</h2>
      <div className="options" role="group" aria-label={label}>
        {options.map(([value, name]) => (
          <button key={value} type="button" aria-pressed={plan[part] === value} onClick={() => change({ [part]: value })}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
  const named = (names: readonly string[]) => names.map((name, i) => [i, name] as const);
  return (
    <div className="builder">
      <div className="rows">
        {row(words.land, 'land', named(words.lands))}
        {row(words.road, 'road', named(words.roads))}
        {row(words.km, 'km', LENGTHS.map((km) => [km, `${km} km`] as const))}
        {row(words.twist, 'twist', named(words.twists))}
        {row(words.hills, 'hills', named(words.hillses))}
      </div>
      <div className="share">
        <button type="button" onClick={() => game?.editStage(codeOf(newPlan(Math.random, plan)))}>{words.another}</button>
        <Copy code={code} />
        <Enter />
      </div>
      <p className="quiet small">{words.note}</p>
      {recent.length > 0 && (
        <>
          <h2>{words.recent}</h2>
          <div className="options">
            {recent.map((c) => (
              <button key={c} type="button" aria-pressed={c === code} title={c} onClick={() => game?.editStage(c)}>
                {stageById(CUSTOM + c).name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Copy({ code }: { code: string }) {
  const { builder } = useText();
  const [copied, setCopied] = useState('');
  return (
    <p className="code">
      {builder.code} <output>{code}</output>
      <button type="button" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(code), () => undefined)}>
        {copied === code ? builder.copied : builder.copy}
      </button>
    </p>
  );
}

function Enter() {
  const { builder } = useText();
  const game = useGame();
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const plan = parseCode(typed);
    setWrong(!plan);
    if (!plan) return;
    setTyped('');
    game?.editStage(codeOf(plan));
  };
  return (
    <form className="code" onSubmit={submit}>
      <input value={typed} maxLength={12} placeholder={builder.enter} aria-label={builder.enter} aria-invalid={wrong} onChange={(e) => setTyped(e.target.value)} />
      <button type="submit">{builder.open}</button>
      {wrong && <span className="slower" role="alert">{builder.wrong}</span>}
    </form>
  );
}
