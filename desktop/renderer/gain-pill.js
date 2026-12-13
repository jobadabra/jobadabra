// "+8 possible" / "+8 from tailoring": the violet pill beside a score ring (Jobs rows, the drawer's header), for what renderer/score-gain.js found.
// "+8 · Tailor CV": the same pill as a button that starts the tailoring (owner, 13 Dec 2026: "we should make sure it's very visible to the users"); what is already won stays a plain pill.
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el, pill} from './components.js';
import {icon} from './icons.js';
import {wand} from './magic.js';

/** The pill for a gain ({gained} or {possible}), with the two scores on hover. */
export const gainPill = gain => (gain.gained ? pill(t('helpers.gainWon', {points: gain.gained}), 'violet', {title: t('helpers.gainWonTip', {from: gain.from, to: gain.from + gain.gained})})
  : pill(t('helpers.gainPossible', {points: gain.possible}), 'violet', {title: t('helpers.canReach', {score: gain.to})}));

/** The pill for a gain still to win, as a button: `run()` tailors the CV; `busy`: it is being tailored now. */
export function gainButton(gain, {run, busy = false}) {
  const node = Object.assign(el('button', `ui-pill tone-violet gain-button${busy ? ' is-busy' : ''}`), {type: 'button', disabled: busy, title: t('helpers.canReach', {score: gain.to})});
  node.append(icon('scissors'), busy ? t('pagesTailorFirst.pillBusy') : t('pagesTailorFirst.pill', {points: gain.possible}));
  node.dataset.feature = 'tailor';   // feature-signals.js
  node.addEventListener('click', event => { event.stopPropagation(); run(); });
  return wand(node);
}
