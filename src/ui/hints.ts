import { type BindingId, type Bindings, keyName } from '../input/bindings';

/** Pages behind the cog, in the order of the tabs. The cog opens the first. */
export const SETTINGS_PAGES = ['graphics', 'music', 'controls', 'account', 'credits'] as const;

/** Keys worth remembering while driving. */
const SHOWN = ['camera', 'lights', 'wipers', 'handbrake', 'reset', 'restart', 'voice'] as const satisfies readonly BindingId[];
export type HintId = (typeof SHOWN)[number];

/** The keys to show on screen, as the player has set them. */
export function hintsFor(bindings: Bindings): (readonly [HintId, string])[] {
  return SHOWN.flatMap((id) => {
    const [code] = bindings[id];
    return code ? [[id, keyName(code)] as const] : [];
  });
}
