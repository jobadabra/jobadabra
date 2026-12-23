// The mark of a row's next step (renderer/step-mark.js), drawn: an icon and two or three words, the whole sentence on hover and keyboard focus (tooltip.js). The Jobs list, the board and Applying draw this one.
import {chip} from './components.js';

/** A mark of step-mark.js markOf ({icon, text, tone, tip}) -> its chip; without a `tip` it has no tooltip and no keyboard stop. */
export function markChip({icon, text, tone, tip}) {
  const node = chip(text, {tone, glyph: icon});
  node.classList.add('step-mark');
  if (tip && tip !== text) { node.dataset.tipWhole = tip; node.tabIndex = 0; }
  return node;
}
