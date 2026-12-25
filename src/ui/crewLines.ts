import { RIVALS } from '../game/cup';
import { type Remark, REMARKS } from '../game/chatter';
import { LESSONS } from '../game/school';
import type { NoteKind, PaceNote } from '../world/route';
import { WEATHER_IDS } from '../world/weather';
import type { Language } from './i18n';
import { handbrakeKey, taskText } from './lessons';
import { noteText, troubleText, weatherText } from './notes';
import { DEFAULT_BINDINGS } from '../input/bindings';

/** Below this many metres between two notes, the second comes straight away. */
const AT_ONCE = 14;
const LINKS = { it: ['subito', 'poi'], en: ['into', 'then'] } as const;

/** Notes read in one breath, one recorded line each. */
export function noteLines(notes: readonly PaceNote[], language: Language): string[] {
  return notes.map((note, i) => {
    const before = notes[i - 1];
    if (!before) return noteText(note, language);
    const gap = note.index - before.index - before.length;
    return `${LINKS[language][gap < AT_ONCE ? 0 : 1]} ${noteText(note, language)}`;
  });
}

const REMARK_LINES: Record<Language, Record<Remark, readonly string[]>> = {
  it: {
    crash: ['Ahia! Tutto bene?', 'Piano, piano!', 'Questa l’abbiamo sentita!', 'Occhio, così la rompiamo!'],
    wide: ['Siamo larghi, rientra!', 'Torna in strada, dai!', 'Così ci danno la penalità!'],
    spin: ['Ci siamo girati! Calma, riparti.', 'Testacoda! Dai, rimettila dritta.', 'Niente panico, giriamola.'],
    tow: ['Ok, siamo di nuovo in strada. Vai!', 'Ripartiamo, testa bassa.', 'Dai, non è finita. Vai!'],
    wheel: ['Abbiamo perso una ruota! Portiamola in fondo.', 'La ruota non c’è più! Vai piano.', 'Siamo su tre ruote! Tienila dritta!'],
    puncture: ['Abbiamo forato! Gestiscila.', 'Gomma a terra! Attento in curva.', 'Foratura! Non forzare.'],
    engine: ['Il motore non va bene, lo sento.', 'Stiamo perdendo potenza!', 'Senti che rumore! Il motore soffre.'],
    boiled: ['Il motore bolle! Alza il piede!', 'Temperatura altissima, rallenta!', 'Stiamo fondendo! Lascialo respirare.'],
    radiator: ['Il radiatore perde! Occhio alla temperatura.', 'Perdiamo acqua, tieni d’occhio il motore.', 'Radiatore rotto! Non tirare troppo.'],
    lights: ['Abbiamo perso un faro!', 'Un faro è andato, occhio!', 'Vedo meno, si è rotto un faro.'],
    ahead: ['Siamo davanti! Continua così!', 'Bel parziale, siamo più veloci!', 'Ottimo! Stiamo guadagnando.'],
    behind: ['Siamo un po’ indietro, spingi!', 'Dobbiamo recuperare, forza!', 'Il tempo c’è ancora. Dai gas!'],
    record: ['È tempo da record! Non mollare adesso!', 'Siamo da record! Tienila pulita!', 'Ci siamo quasi, è il record! Vai, vai!'],
    jump: ['Che volo!', 'Wow! Che salto!', 'Bell’atterraggio!'],
    drift: ['Che traverso!', 'Bellissima questa!', 'Così si guida!'],
    finish: ['Traguardo! Bel lavoro.', 'Finita! Bravi tutti e due.', 'Arrivati! Ora respira.'],
    finishRecord: ['Record! Incredibile, ce l’abbiamo fatta!', 'È il nuovo record! Che gara!', 'Nessuno era mai andato così forte! Record!'],
    retired: ['È finita qui. Peccato.', 'Niente da fare, ci fermiamo.', 'Basta, la macchina non va più.'],
  },
  en: {
    crash: ['Ouch! You all right?', 'Easy, easy!', 'I felt that one!', 'Careful, we will break it!'],
    wide: ['We are wide, get back on!', 'Back on the road, come on!', 'That will cost us a penalty!'],
    spin: ['We have spun! Stay calm, get going.', 'Spin! Come on, point it straight.', 'No panic, turn it round.'],
    tow: ['Okay, we are back on the road. Go!', 'Off we go again, head down.', 'Come on, it is not over. Go!'],
    wheel: ['We have lost a wheel! Let’s bring it home.', 'The wheel is gone! Take it easy.', 'We are on three wheels! Keep it straight!'],
    puncture: ['We have a puncture! Look after it.', 'Flat tyre! Careful in the bends.', 'Puncture! Do not push it.'],
    engine: ['The engine does not sound right.', 'We are losing power!', 'Hear that noise? The engine is hurting.'],
    boiled: ['The engine is boiling! Lift off!', 'Temperature is sky high, slow down!', 'We are cooking it! Let it breathe.'],
    radiator: ['The radiator is leaking! Watch the temperature.', 'We are losing water, mind the engine.', 'Radiator is broken! Do not push too hard.'],
    lights: ['We have lost a headlight!', 'One headlight is gone, careful!', 'I can see less, a headlight broke.'],
    ahead: ['We are ahead! Keep it up!', 'Good split, we are faster!', 'Great! We are gaining.'],
    behind: ['We are a bit behind, push!', 'We need to catch up, come on!', 'There is still time. Go for it!'],
    record: ['This is record pace! Do not let go now!', 'We are on for the record! Keep it clean!', 'Nearly there, it is the record! Go, go!'],
    jump: ['What a flight!', 'Wow! What a jump!', 'Nice landing!'],
    drift: ['What a slide!', 'That was beautiful!', 'Now that is driving!'],
    finish: ['Finish line! Good job.', 'Done! Well done, both of us.', 'We made it! Now breathe.'],
    finishRecord: ['Record! Unbelievable, we did it!', 'It is the new record! What a run!', 'Nobody has ever been this fast! Record!'],
    retired: ['That is the end of it. Pity.', 'Nothing we can do, we stop here.', 'That is it, the car will not go on.'],
  },
};

export const remarkLines = (remark: Remark, language: Language): readonly string[] => REMARK_LINES[language][remark];

export const countLine = (call: number, language: Language): string => (call > 0 ? String(call) : language === 'it' ? 'via!' : 'go!');

export const slowCarLine = (language: Language): string => (language === 'it' ? 'attenzione, auto lenta davanti' : 'caution, slow car ahead');

const PLAIN: readonly NoteKind[] = ['jump', 'crest', 'bridge', 'ford', 'narrow', 'animals', 'accident', 'tunnel', 'village', 'leap', 'torrent'];

/** Every line there is, for the script that records them. */
export function allLines(language: Language): string[] {
  const at = { index: 0, length: 0, long: false, grade: 1 };
  const notes: PaceNote[] = [
    ...(['left', 'right'] as const).flatMap((kind) => [1, 2, 3, 4, 5, 6].flatMap((grade) => [false, true].map((long) => ({ ...at, kind, grade, long })))),
    ...[1, -1].map((grade) => ({ ...at, kind: 'hairpin' as const, grade })),
    ...PLAIN.map((kind) => ({ ...at, kind })),
  ];
  const spoken = notes.map((n) => noteText(n, language));
  const key = handbrakeKey(DEFAULT_BINDINGS, language);
  return [
    ...new Set([
      ...spoken, ...LINKS[language].flatMap((link) => spoken.map((s) => `${link} ${s}`)),
      ...[3, 2, 1, 0].map((n) => countLine(n, language)), slowCarLine(language),
      ...WEATHER_IDS.map((w) => weatherText(w, language)),
      ...RIVALS.flatMap((name) => (['wide', 'puncture', 'retired'] as const).map((kind) => troubleText({ name, kind }, language))),
      ...REMARKS.flatMap((r) => remarkLines(r, language)),
      ...LESSONS.flatMap((l) => l.tasks.map((t) => taskText(t, key, language))),
    ]),
  ];
}
