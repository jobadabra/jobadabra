// Small parts of the Applying drawer's live card (session-live.js): the Send that waits, the "N filled" fold, and a site check that opens the live view by itself.
// Owner, 23 Dec 2026, on the pictures, via coordinator 27: "Yes, build it (Recommended)"; for the answers before Send, "Keep them open (Recommended)". Guard: test/unit/renderer/one-place.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {oneCount} from '../session-steps-list.js';
import {DROPPED} from '../live-view-state.js';
import {isSubmitted} from '../session-state.js';
import {actionButton} from './action-row.js';
import {$} from './core.js';

/**
 * The footer's Send while something is left: it looks off, takes the keyboard's focus so its reason can be read there too, and does nothing when pressed.
 * Invariant: it holds no way to send; the real Send is another button (session-live.js), so a press on an old one sends nothing.
 */
export function sendLater() {
  const why = t('pagesApplying.yoursAfter'), node = actionButton(t('pagesNextStep.buttonReviewSend'), 'primary', () => {}, 'send');
  node.setAttribute('aria-disabled', 'true');
  node.setAttribute('aria-description', why);
  node.dataset.tip = why;   // tooltip.js shows it on hover and on focus
  return node;
}

/** How many answers the form holds, by the panel's one count (A98, A234), or 0 when nothing says. Pure. */
export function filledCount(form) {
  if (!form || form.account) return 0;
  const {total, left} = oneCount(form) || {total: Number(form.total) || 0, left: Number(form.left) || 0};
  return Math.max(0, total - left);
}
/** The Details fold's words: "12 filled" with Details on its right, or plain Details when no count is given (Ready to send lists every answer itself; a Chrome session). */
export function paintFold(count) {
  const more = $('ss-details-more');
  $('ss-details-title').textContent = count ? t('pagesSession.filledFold', {count}) : t('pagesSessionSimple.details');
  more.textContent = count ? t('pagesSessionSimple.details') : '';
  more.hidden = !count;
}

/** The answered questions, first in the Details fold; null takes out those of the drawer shown before. */
export function foldAnswered(asks) {
  const head = $('ss-details-head');
  for (const old of head.parentElement?.querySelectorAll?.(':scope > .ss-asked') || []) if (old !== asks) old.remove();
  if (asks && head.nextElementSibling !== asks) head.after(asks);
}

/** A Chrome session's fold is plain Details, and so is a sent one's (its sent band paints no fold); one of Jobadabra's own forms gets its count with its card (session-live.js). */
export const plainFold = item => { if (!item.background || isSubmitted(item)) { paintFold(null); foldAnswered(null); } };

/** Scrolls a hidden form's page to its site check -> {taken}. Only for Jobadabra's own browser: there is no Chrome tab of the person's to find or open again. */
export const findCheck = (item, company) => window.pilot.reviewFocus(item.id, '', item.url, company, 'check');

/**
 * A site's check opens the live view by itself, once each time a check comes: Hide stays hidden. `v`: the open view; `watch(found)`: opens it, `found`: the page scrolled to the check, so the opening keeps that place.
 * It only looks: it never opens a closed form again, takes no focus from a box the person types in, and solves nothing.
 */
export async function checkOpens(v, card, {find, watch, current}) {
  if (card.kind !== 'check') { v.checkShown = ''; return; }
  // Why (30 Dec 2026, the apply suite's bot-check restart step): the move to the app's own browser closes the copy being watched, and the card is still the same check: the own copy opens in its place, once.
  if ($('ss-drawer-layer')?.hidden === true) return;   // a drawer the person has not opened watches nothing (30 Dec 2026: that watch moved a job to the app's own browser)
  const which = card.own === 'shown' && v.state.note === DROPPED ? 'own' : 'check';
  if (v.state.kind !== 'hidden' || v.checkShown === 'own' || (v.checkShown && which !== 'own')) return;
  v.checkShown = which;
  const result = await Promise.resolve(find?.()).catch(() => null);
  if (current() && v.card?.kind === 'check' && v.state.kind === 'hidden') watch(result?.taken === true);
}
