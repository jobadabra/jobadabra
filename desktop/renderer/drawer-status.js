// The one status of an application in Applying (pure): icon, colour, headline, sentence and the path Filled → Send pressed → Site's answer. The drawer's band and the list row both read it, so they cannot disagree.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {pressedForm, pressedRefused, pressedUnsure, afterPressOf} from './ready-groups.js';
import {sessionCard} from './live-card.js';

/** -> "0:07" for the time since `at` (ms); '' when there is no time. */
export function elapsedLabel(at, now = Date.now()) {
  if (!at) return '';
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// Why (owner, 21 Dec 2026, via coordinator 27: "Let's add some colors/icons to transmit visually the status to the user"): a kind of state has one icon and one colour, always shown with words.
const LOOKS = {
  working: {tone: 'info', icon: 'refresh', moving: true},
  sending: {tone: 'info', icon: 'send', moving: true},
  queued: {tone: 'info', icon: 'clock', moving: false},
  yours: {tone: 'warn', icon: 'hand', moving: false},
  ready: {tone: 'good', icon: 'send', moving: false},
  sent: {tone: 'good', icon: 'check-circle', moving: false},
  refused: {tone: 'bad', icon: 'x-circle', moving: false},
  unknown: {tone: 'warn', icon: 'help', moving: false},
};
const SEND_WORDS = {checking: 'sendChecking', pressing: 'sendPressing', waiting: 'sendWaiting'};

/** What `background` says is going on with a Send: {step, since, at} while main works on it, or a press the window made that main has not reported yet ('checking'); null otherwise. */
export const sendOf = (background = {}, pressedAt = 0) => (background.send?.step ? background.send
  : background.state === 'submitting' ? {step: 'waiting', at: background.submittedAt || 0, since: background.submittedAt || 0}   // clicked: main reports no step of its own any more
    : pressedAt ? {step: 'checking', at: pressedAt, since: pressedAt} : null);

function kindOf(background, card, send, submitted) {
  if (submitted || background.state === 'receipt_confirmed') return 'sent';
  if (send) return 'sending';
  if (pressedRefused(background)) return 'refused';
  if (pressedUnsure(background) && background.state !== 'queued') return pressedForm(background) ? 'yours' : 'unknown';
  if (card?.kind === 'waiting') return background.restored || background.pressed ? 'working' : 'queued';
  if (card?.kind === 'filling' || card?.kind === 'countdown') return 'working';
  if (card?.kind === 'ready' || (card?.kind === 'served' && card.tone === 'good') || (card?.kind === 'review' && background.state === 'ready_for_review' && !card.asks && !card.names && !card.show)) return 'ready';
  if (card?.kind === 'posting') return 'refused';
  return 'yours';
}

// done | now | failed | todo, for Filled → Send pressed → Site's answer.
function marks(kind, background, send) {
  if (kind === 'sent') return ['done', 'done', 'done'];
  if (kind === 'refused') return pressedRefused(background) ? ['done', 'done', 'failed'] : ['failed', 'todo', 'todo'];
  if (kind === 'sending') return send?.step === 'waiting' ? ['done', 'done', 'now'] : ['done', 'now', 'todo'];
  if (kind === 'unknown' || pressedUnsure(background)) return ['done', 'done', 'now'];
  if (kind === 'ready') return ['done', 'todo', 'todo'];
  return ['now', 'todo', 'todo'];
}

const HEADLINES = {sent: 'sentTitle', sending: 'sendingTitle'};

/**
 * `card`: live-card.js liveCard's answer (its title and note are the headline and sentence of every state it words); `pressedAt`: when this window pressed Send and main has not said so yet.
 * -> {kind, tone, icon, moving, working, title, text, since, path: [{label, mark}]}. `working`: the app is at work, so nothing on the page may look like the person's turn.
 */
export function drawerStatus({background = {}, card = null, submitted = false, pressedAt = 0} = {}) {
  const send = sendOf(background, pressedAt), kind = kindOf(background, card, send, submitted), look = LOOKS[kind];
  const spam = afterPressOf(background) === 'spam';
  const title = HEADLINES[kind] ? t(`pagesApplying.${HEADLINES[kind]}`) : card?.title || '';
  const text = kind === 'sending' ? t(`pagesApplying.${SEND_WORDS[send?.step || 'waiting']}`) : kind === 'sent' ? t('pagesApplying.sentNote') : card?.note || '';
  const labels = [t('pagesApplying.pathFilled'), t('pagesApplying.pathPressed'), kind === 'refused' && spam ? t('pagesApplying.pathSpam') : t('pagesApplying.pathAnswer')];
  return {kind, ...look, working: kind === 'working' || kind === 'sending' || kind === 'queued', title, text, since: send?.since || 0,
    path: marks(kind, background, send).map((mark, at) => ({label: labels[at], mark}))};
}

/** The same status for a list row of `entry`, from what a row knows (no page read), so the row and the drawer agree; null for a Chrome session. */
export const rowStatus = (entry, pressedAt = 0) => (entry.background ? drawerStatus({background: entry.background, card: sessionCard(entry), pressedAt}) : null);
