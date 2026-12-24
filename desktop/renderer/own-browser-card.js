// The drawer's card of a job held at a robot check while it moves to, or is in, Jobadabra's own browser (main's lib/own-browser-jobs.js; spec 2026-12-23-check-from-the-phone-design.md, 3/4).
// Words (owner, 24 Dec 2026, "Yes, use these (Recommended)"): moving, refused there too, waiting for a free place; the check card keeps "A bot check needs you" and its approved note.
import {t} from '../i18n/index.js';

const NOTES = {moving: 'helperFlow.ownMoving', waiting: 'helperFlow.ownWaiting', refused: 'helperFlow.ownRefused', less: 'helperFlow.ownLess'};

/**
 * Pure: the card for `background.ownBrowser` (the move's last state, kept on the row by main), or null when the job is not moving. `pill` and `meta`: the check card's own.
 * shown: the check on the own copy's live page, the person's own Submit after it; moving, waiting, less: the hidden copy's page meanwhile, with what is happening; refused: no page here, Chrome next.
 */
export function ownBrowserCard(background, {pill = null, meta = ''} = {}) {
  const state = background?.ownBrowser || '';
  if (!state || background.submittedAt) return null;   // a press settles it: the card of a pressed form says so (handedCard)
  const check = {kind: 'check', title: t('helperFlow.botNeedsYou'), meta, pill, tone: 'warn', frame: 'warn', filling: '', marks: true, own: state};
  if (state === 'shown') return {...check, live: true, input: true, note: t('helperFlow.solveBotYourself'), submit: {on: false, hint: t('helperFlow.afterBotSubmit')}};
  if (!NOTES[state]) return null;
  return {...check, live: state !== 'refused', input: false, note: t(NOTES[state]), submit: null};
}
