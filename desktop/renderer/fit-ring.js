// The score ring: a circle filled to the fit, the number inside (style.css .fit-ring). Drawn by the Jobs list rows and the job drawer's
// header, so both read the same. `size` adds a modifier class ('lg' in the drawer).
import {el} from './components.js';
import {icon} from './icons.js';

/** True for a score made with older settings (the engine's `stale` mark) that still has a number: the one rule every ring draws an old score by. */
export const isOldScore = job => !!job.stale && job.fit != null;

/**
 * The score ring: a circle filled to `fit`, the number inside; `size` adds a modifier ('lg' in the drawer). `gain` (score-gain.js scoreGain): the points tailoring won (violet) or can win (pale violet). `old` (isOldScore): a dashed grey ring with a refresh badge.
 * Why (13 Nov 2026, owner: "Realistic ring, never hidden"): an old score keeps its number; its look says old and the tooltip says re-score, so no word sits under it.
 * `press` ({run, busy, label, tip}): the job's own Re-score. The refresh badge is then a button (owner, 13 Dec 2026: "clicking on this should re-score"); busy turns an arc around the number, which stays. */
export function fitRing(fit, size = '', old = false, gain = null, press = null) {
  const ring = el('div', ['fit-ring', size, old ? 'is-old' : ''].filter(Boolean).join(' '));
  ring.style.setProperty('--p', fit ?? 0);
  if (gain) {
    ring.classList.add(gain.gained ? 'has-gained' : 'can-gain');
    ring.style.setProperty('--g', gain.gained ? gain.from : gain.to);
  }
  ring.append(el('span', '', fit ?? '–'));
  if (press?.busy) ring.classList.add('is-rescoring');
  else if (old && fit != null && press) {   // no press (applied, dismissed: the engine does not score them): the dashed ring alone says old
    const badge = Object.assign(el('button', 'fit-old-badge'), {type: 'button', title: press.tip});
    badge.append(icon('refresh'));
    badge.setAttribute('aria-label', press.label);
    badge.addEventListener('click', event => { event.stopPropagation(); press.run(); });   // the ring under it opens the score's reasons
    ring.append(badge);
  }
  return ring;
}
