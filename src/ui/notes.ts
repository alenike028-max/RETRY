import type { PaceNote } from '../world/route';
import type { WeatherId } from '../world/weather';
import type { Trouble } from '../game/rivals';
import { type Language, STRINGS } from './i18n';

const FEATURES = {
  it: { jump: 'attenzione, salto', crest: 'dosso', bridge: 'ponte', ford: 'attenzione, guado', narrow: 'strettoia', animals: 'pericolo, animali', accident: 'pericolo, auto ferma', tunnel: 'galleria', village: 'paese, strada stretta', leap: 'attenzione, grande salto', torrent: 'attenzione, guado profondo' },
  en: { jump: 'caution, jump', crest: 'crest', bridge: 'bridge', ford: 'caution, water splash', narrow: 'narrows', animals: 'danger, animals', accident: 'danger, car stopped', tunnel: 'tunnel', village: 'village, tight road', leap: 'caution, big jump', torrent: 'caution, deep water' },
} as const;

/** Said when the weather starts to turn. */
export function weatherText(weather: WeatherId, language: Language): string {
  const it = { sun: 'Torna il sereno', sunset: 'Si fa chiaro', rain: 'Inizia a piovere', snow: 'Inizia a nevicare', fog: 'Sta arrivando la nebbia', wind: 'Si alza il vento', night: 'Sta calando il buio' };
  const en = { sun: 'The sky is clearing', sunset: 'It is getting light', rain: 'It is starting to rain', snow: 'It is starting to snow', fog: 'Fog is coming in', wind: 'The wind is picking up', night: 'It is getting dark' };
  return (language === 'it' ? it : en)[weather];
}

/** News of a rival's mistake. */
export function troubleText({ name, kind }: Trouble, language: Language): string {
  return STRINGS[language].trouble[kind].replace('{name}', name);
}

/** What the co-driver says. */
export function noteText(note: PaceNote, language: Language): string {
  const it = language === 'it';
  switch (note.kind) {
    case 'left':
    case 'right': {
      const side = it ? (note.kind === 'left' ? 'sinistra' : 'destra') : note.kind;
      return `${side} ${note.grade}${note.long ? (it ? ', lunga' : ', long') : ''}`;
    }
    case 'hairpin':
      if (it) return `tornante ${note.grade > 0 ? 'sinistro' : 'destro'}`;
      return `hairpin ${note.grade > 0 ? 'left' : 'right'}`;
    default:
      return FEATURES[language][note.kind];
  }
}
