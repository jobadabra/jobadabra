// The drawer of a form in Ready to send: its answers to read (ready-review.js), the live page only when asked, and a Send that sends exactly what was read (owner, 21 Dec 2026: "IN ready to send should be
// only the button "Send"… See all the form fields (answers)… option for show live preview"). Also the live page in its own window, for every held form: which session is there, and the line that says so.
// Invariants: Send is off until the answers were read from the open page and nothing required is empty; it carries those answers, and the app presses nothing when the page holds others.
// Guard: test/unit/renderer/ready-drawer.test.js. session-live.js draws the card and asks this file for its parts.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {actionButton} from './action-row.js';
import {readyReview} from './ready-review.js';
import {pressed} from './press-watch.js';

const w = (key, values) => t(`pagesReadyReview.${key}`, values);
let away = '';   // the session whose live page is in its own window (lib/live-window.js), '' for none
let watching = false;

/** Whether `id`'s live page is in its own window. */
export const isAway = id => !!id && away === id;
/** Follows the own window: `onBack(session)` when it closed and the page is the drawer's again. */
export function followWindow(onBack) {
  if (watching) return;
  watching = true;
  window.pilot.onLiveWindow?.(({session, open} = {}) => { if (open || away !== session) return; away = ''; onBack(session); });
}
/** Opens `item`'s live page in its own window, or brings that window forward. -> {ok, error?}. */
export async function openAway(item) {
  const title = [item.company, item.title].filter(Boolean).join(' · ');
  const result = await Promise.resolve(window.pilot.liveWindowOpen(item.id, title)).catch(error => ({ok: false, error: String(error?.message || error)}));
  if (result?.ok) away = item.id;
  return result || {ok: false};
}
/** The one line where the live page would be: Show live, or where it is now with the way back. */
export function liveLine(id) {
  const line = el('div', 'rv-live'), words = el('div', '');
  words.append(el('b', '', w('away')), el('span', 'muted small', w('awayLead')));
  line.append(icon('external'), words, actionButton(w('back'), 'secondary', () => window.pilot.liveWindowClose(id), 'collapse'));
  return line;
}

/** Pure: whether the drawer shows the answers to read: the form check's ready stands, its page is open, and nothing is asked. `card`: live-card.js liveCard. */
export const showsReview = (item, card) => item.background?.state === 'ready_for_review' && !item.background.manualOverride && card.live && !card.asks && !card.names;
/** The view's review, made and read once per open form; `on`: ready-review.js. */
export function reviewOf(v, on) {
  if (!v.review) { v.review = readyReview({session: v.id, knockouts: on.knockouts, unread: on.unread, waits: on.waits, on}); v.review.read(); }
  v.review.regroup();
  return v.review;
}
/** The title's second line: how many questions were read, '' until they were. */
export const reviewMeta = review => (review.state === 'read' ? w('meta', {count: review.count}) : '');
/** The title while the answers are there to read. */
export const reviewTitle = () => w('title');
/** Whether Send may be pressed: the answers were read from the page, and no required question is open. `review`: ready-review.js readyReview, or none yet. */
export const canSend = review => review?.state === 'read' && !review.left.length && !review.busy;
/** Whether a press on `id`'s Send may still send: a button kept from before a redraw sends nothing once a question is open again or another application is shown. `v`: the open view. */
export const stillReady = (v, id) => v?.id === id && showsReview(v.item, v.card) && canSend(v.review);
/**
 * Send, with the answers the person read. -> main's answer; a form that changed in between is read again, what changed is marked, and nothing was sent.
 */
export async function sendRead(v, problem) {
  pressed('send', v.id);
  const result = await Promise.resolve(window.pilot.liveSubmit(v.id, v.review.rows())).catch(error => ({ok: false, error: error.message}));
  if (result?.ok) return result;
  if (result?.changed) { await v.review.read(); v.review.markChanged(result.changed); problem(w('notSent'), w('notSentHint', {questions: result.changed.join(' · ')})); return result; }
  problem(t('pagesJobs.notSubmitted'), result?.error || t('pagesCommon.tryAgain'));
  return result || {ok: false};
}
