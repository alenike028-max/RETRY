import type { PaceNote } from '../world/route';
import type { Language } from './i18n';

const FEATURES = {
  it: { jump: 'attenzione, salto', crest: 'dosso', bridge: 'ponte', ford: 'attenzione, guado', narrow: 'strettoia', animals: 'pericolo, animali', accident: 'pericolo, auto ferma' },
  en: { jump: 'caution, jump', crest: 'crest', bridge: 'bridge', ford: 'caution, water splash', narrow: 'narrows', animals: 'danger, animals', accident: 'danger, car stopped' },
} as const;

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
