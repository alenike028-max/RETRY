import type { Task } from '../game/school';
import { type Bindings, keyName } from '../input/bindings';
import type { Language } from './i18n';

/** The handbrake key in words, since the space bar is only a symbol elsewhere. */
export function handbrakeKey({ handbrake: [code = ''] }: Bindings, language: Language): string {
  if (code === 'Space') return language === 'it' ? 'barra spaziatrice' : 'space bar';
  return keyName(code);
}

/** What to do, for the screen and for the co-driver's voice. `key` is the handbrake key. */
export function taskText({ goal, amount, inARow, from = 0, within = 0 }: Task, key: string, language: Language): string {
  const it = language === 'it';
  switch (goal) {
    case 'speed':
      return it ? `Accelera sul dritto fino a ${amount} chilometri orari.` : `Accelerate on the straight to ${amount} kilometres an hour.`;
    case 'spin':
      if (amount < 120) return it ? `Prendi velocità, lascia il gas, sterza e tira il freno a mano (${key}). Gira l’auto di almeno ${amount} gradi.` : `Build up speed, lift off, steer, and pull the handbrake (${key}). Turn the car by at least ${amount} degrees.`;
      return it ? `Ora un’inversione: tieni sterzo e freno a mano (${key}) finché l’auto guarda indietro.` : `Now turn right around: hold the steering and the handbrake (${key}) until the car faces back.`;
    case 'drift':
      if (amount < 60) return it ? `Entra in curva, dai un colpo di freno a mano (${key}), poi tieni il gas e controsterza. Chiudi la derapata senza uscire.` : `Enter a bend, tap the handbrake (${key}), then keep the throttle on and steer into the slide. End it without leaving the road.`;
      return it ? `Una derapata lunga, da almeno ${amount} punti. Dosa il gas e correggi con lo sterzo.` : `One long drift, worth at least ${amount} points. Balance the throttle and correct with the steering.`;
    case 'bends':
      if (!inARow) return it ? 'Ascolta il copilota: 1 è una curva stretta, 6 è veloce. Frena prima della curva e resta sulla strada.' : 'Listen to the co-driver: 1 is a tight bend, 6 is a fast one. Brake before the bend and stay on the road.';
      return it ? 'Adesso sei curve pulite di fila. Se esci, urti o vai a passo d’uomo si ricomincia.' : 'Now six clean bends in a row. Leave the road, hit something, or crawl, and you start again.';
    case 'stop':
      return it ? `Arriva a ${from} chilometri orari, poi frena a fondo tenendo il volante dritto. Fermati in ${amount} metri.` : `Reach ${from} kilometres an hour, then brake hard with the wheel straight. Stop within ${amount} metres.`;
    case 'jump':
      return it ? `Prendi il dosso dritto e a gas costante. Resta in aria ${(amount / 10).toLocaleString('it')} secondi e atterra sulla strada senza urtare.` : `Take the crest straight, with a steady throttle. Stay in the air for ${amount / 10} seconds and land on the road without hitting anything.`;
    case 'course':
      return it ? `Esame: percorri ${amount} metri in meno di ${within} secondi. Se il tempo scade si riparte da capo.` : `Exam: cover ${amount} metres in under ${within} seconds. When the time runs out, you start again.`;
  }
}
