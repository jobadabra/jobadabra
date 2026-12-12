// "+8 possible" / "+8 from tailoring": the violet pill beside a score ring (Jobs rows, the drawer's header), for what renderer/score-gain.js found.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {pill} from './components.js';

/** The pill for a gain ({gained} or {possible}), with the two scores on hover. */
export const gainPill = gain => (gain.gained ? pill(t('helpers.gainWon', {points: gain.gained}), 'violet', {title: t('helpers.gainWonTip', {from: gain.from, to: gain.from + gain.gained})})
  : pill(t('helpers.gainPossible', {points: gain.possible}), 'violet', {title: t('helpers.canReach', {score: gain.to})}));
