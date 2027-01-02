import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// Text size in the window: the font tokens never draw smaller than 10 px on screen at any zoom (the 80% laptop default would make 11 px text 8.8 px), and the words under Settings → Appearance → Text size. Guarded by test/unit/renderer/zoom.test.js.
export const MIN_ON_SCREEN_PX = 10;
export const BASE = {'--fs-xs': 11, '--fs-sm': 12, '--fs-md': 13, '--fs-base': 14, '--fs-lg': 16, '--fs-value': 16, '--fs-card-title': 18, '--fs-xl': 20};   // tokens.css
// Why (owner, 2 Jan 2027: small titles over larger grey descriptions in Settings): only the two smallest sizes were raised, so zoomed out they passed the titles' 13 and 14 px, and a read value's 16 px. Each size keeps a step over the smallest.
const OVER = {'--fs-base': 0.7, '--fs-lg': 1.7, '--fs-value': 1.7, '--fs-card-title': 2.7, '--fs-xl': 3.7};
// The token sizes to set so the smallest text stays readable at this zoom factor ({} when nothing needs raising).
export function floorTokens(factor) {
  const out = {};
  for (const [name, base] of Object.entries(BASE)) {
    const needed = Math.round((Math.ceil(MIN_ON_SCREEN_PX / (factor || 1) * 10) / 10 + (OVER[name] || 0)) * 10) / 10;
    if (needed > base) out[name] = `${needed}px`;
  }
  return out;
}
export const SIZE_TEXT = {
  small: t('helperTail.smallerZoom'),
  default: t('helperTail.defaultZoom'),
  large: t('helperTail.biggerZoom'),
  other: t('helperTail.customZoom'),
};
