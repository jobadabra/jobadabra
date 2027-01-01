// The one status of an application in Applying (pure): icon, colour, headline, sentence and the path Filled → Send pressed → Site's answer. The drawer's band and the list row both read it, so they cannot disagree.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {date} from '../i18n/format.js';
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
  reopening: {tone: 'info', icon: 'refresh', moving: true},
  sending: {tone: 'info', icon: 'send', moving: true},
  queued: {tone: 'info', icon: 'clock', moving: false},
  waits: {tone: 'warn', icon: 'clock', moving: false},
  yours: {tone: 'warn', icon: 'hand', moving: false},
  ready: {tone: 'good', icon: 'send', moving: false},
  sent: {tone: 'good', icon: 'check-circle', moving: false},
  refused: {tone: 'bad', icon: 'x-circle', moving: false},
  unknown: {tone: 'warn', icon: 'help', moving: false},
};
const WORKING = new Set(['working', 'reopening', 'sending', 'queued']);
const word = (key, values) => t(`pagesApplying.${key}`, values);
// The time of a press; with its day once that day is past.
const clock = at => (at ? date(at, {...(new Date(at).toDateString() === new Date().toDateString() ? {} : {day: 'numeric', month: 'short'}), hour: '2-digit', minute: '2-digit'}) : '');

/**
 * What `background` says is going on with a Send: {step, at} while it is being sent, or null. Main reports `send` until its click (lib/send-step.js); after that the run's own state says it (`submitting`).
 * `pressedAt`: a press this window made that main has not reported yet.
 */
export const sendOf = (background = {}, pressedAt = 0) => (background.send?.step ? background.send
  : background.state === 'submitting' ? {step: 'waiting', at: background.submittedAt || 0}
    : pressedAt && !pressedUnsure(background) ? {step: 'checking', at: pressedAt} : null);   // an outcome the app already has beats this window's own press
const SEND_WORDS = {checking: 'sendChecking', pressing: 'sendPressing', waiting: 'sendWaiting'};

function kindOf(background, card, send, submitted, names) {
  if (submitted || background.state === 'receipt_confirmed') return 'sent';
  if (send) return 'sending';
  if ((background.sendWaits || background.answerCheck) && background.state === 'waiting_to_submit') return 'waits';
  if (pressedRefused(background) || card?.refused && card.kind === 'review') return 'refused';   // card.refused: the site named what it still needs (A169)
  if (pressedUnsure(background) && background.state !== 'queued') return pressedForm(background) ? 'yours' : 'unknown';
  if ((background.restored || background.pressed) && (card?.kind === 'waiting' && !card.queued || card?.kind === 'filling')) return 'reopening';
  if (card?.kind === 'waiting') return 'queued';
  if (card?.kind === 'filling' || card?.kind === 'countdown') return 'working';
  if (names.length) return 'yours';   // never "Ready to send" above a question still open
  if (card?.kind === 'ready' || (card?.kind === 'review' && background.state === 'ready_for_review' && !card.asks && !card.names && !card.show)) return 'ready';
  if (card?.kind === 'posting') return 'refused';
  return 'yours';
}

/** The site's check came after the Send (A148): Send pressed is done and the site's answer waits on the check. */
const afterSendCheck = background => !!background.submittedAt && background.reason === 'captcha_runtime';   // words-ok: our own hand-off reason id

// done | now | failed | todo, for Filled → Send pressed → Site's answer.
function marks(kind, background, send) {
  if (kind === 'sent') return ['done', 'done', background.state === 'receipt_confirmed' ? 'done' : 'todo'];
  if (kind === 'refused') return pressedRefused(background) || background.refusedAt ? ['done', 'done', 'failed'] : ['failed', 'todo', 'todo'];
  if (kind === 'sending') return send.step === 'waiting' ? ['done', 'done', 'now'] : ['done', 'now', 'todo'];
  if (kind === 'unknown' || pressedUnsure(background) || afterSendCheck(background)) return ['done', 'done', 'now'];
  if (kind === 'waits') return ['done', 'now', 'todo'];
  if (kind === 'ready' || background.reason === 'filled_on_server') return ['done', 'todo', 'todo'];   // words-ok: our own hand-off reason id
  return ['now', 'todo', 'todo'];
}

// The step of a form being opened again, from what the app really knows: the run's state and the page's own count of fields.
// A98 (owner, 22 Dec 2026, "Required + CV upload (Recommended)"): the panel's one count (`count`, {total, left}) once it is known, so the drawer and the panel say one N of M.
function reopenStep(background, facts, count) {
  if (count) return count.left ? word('stepAnswersCount', {done: count.total - count.left, total: count.total}) : word('stepChecking');
  // Why (A127, 0.9.87 live): a page that already counts its fields is past opening, whatever the run's state says.
  if (background.state !== 'filling' && !facts?.fields) return word('stepOpening');
  if (!facts?.fields) return word('stepAnswers');
  return facts.filled < facts.fields ? word('stepAnswersCount', {done: facts.filled, total: facts.fields}) : word('stepChecking');
}

// The receipt's own words (#5118) say whether the Applied record is still being saved, or could not be. An application the person said was sent never claims the site received it.
const receivedWords = background => (background.receiptAt ? word('sentNoteAt', {time: clock(background.receiptAt)}) : word('sentNote'));
const sentWords = (background, card) => (card?.kind === 'receipt' ? {title: card.title, text: card.note} : {title: word('sentTitle'), text: background.state === 'receipt_confirmed' ? receivedWords(background) : ''});

/** What the band says under "N questions left": where they are finished, and that Send comes after; "here" only when every one of them is (`pageLeft`: one is finished in the live preview). */
function leftNote(names, pageLeft) {
  if (pageLeft || !names.length) return word('yoursAfter');
  return word(names.length === 1 ? 'yoursNoteOne' : 'yoursNote');
}

// The headline and sentence of each kind; any other kind (a bot check, a sign-in, a closed form) keeps its card's own (live-card.js).
// One answer is being checked before the Send (lib/answer-check.js), or our site did not answer before it (lib/send-owner.js): Full automation's goes by itself later, the person's own never does.
const unansweredWords = (kind, {answerCheck, sendSignedOut}) => (sendSignedOut && !answerCheck ? {title: kind === 'waits' ? t('pagesHeldForm.sendWaits') : t('pagesHeldForm.notYet'), text: kind === 'waits' ? t('pagesHeldForm.signedOutNote') : t('pagesHeldForm.signedOutAgain')} : answerCheck ? {title: t('pagesHeldForm.answerCheck'), text: t('pagesHeldForm.answerCheckNote')} : kind === 'waits' ? {title: t('pagesHeldForm.sendWaits'), text: t('pagesHeldForm.sendWaitsNote')} : {title: t('pagesHeldForm.notYet'), text: t('pagesHeldForm.noAnswer')});
// An answer nobody could check is named, to be read before the person's Send (lib/answer-check.js).
const readyText = ({uncheckedAnswer}) => (uncheckedAnswer ? t('pagesHeldForm.answerUnchecked', {question: uncheckedAnswer}) : word('readyNote'));
function words(kind, {background, card, send, facts, names, count, pageLeft}) {
  // The receipt's own words (#5118) say whether the Applied record is still being saved, or could not be.
  if (kind === 'sent') return sentWords(background, card);
  if (kind === 'sending') return {title: word('sendingTitle'), text: word(SEND_WORDS[send.step])};
  if (kind === 'reopening') return {title: card?.kind === 'filling' ? t('helperFlow.reopeningTitle') : card?.title || '', text: reopenStep(background, facts, count)};
  if (background.sendWaits || background.answerCheck) return unansweredWords(kind, background);
  if (kind === 'ready') return {title: t('pagesPipeline.ready'), text: readyText(background)};
  if (kind === 'unknown') return {title: card?.title || '', text: word('unsureNote')};
  // Why (owner, 21 Dec 2026: everything happens in the app, and Send is a later step): a form with answers left never says to submit it yourself.
  // Why-changed: the title named every question left — owner, 22 Dec 2026, via coordinator 27, A138 ("too long/verbose", "too hard to read"): only the count; the names are the numbered list under it.
  if (kind === 'yours' && card?.full && !names.length) return {title: card.title, text: `${card.submit.hint}.`};
  if (kind === 'yours' && card?.kind === 'review' && card.step !== 'signIn') {
    return {title: names.length ? word('answersLeft', {count: names.length}) : card.title, text: card.asks && background.mode === 'auto' ? card.note : leftNote(names, pageLeft)};   // Full automation sends after the last answer: said before it
  }
  // Why: a site's check is solved by the person on the page, and nothing here says what comes next unless the band does (the card's own hint).
  if (card?.kind === 'check' && card.submit?.hint) return {title: card.title, text: `${card.note} ${card.submit.hint}.`};
  return {title: card?.title || '', text: card?.note || ''};
}

/**
 * `card`: live-card.js liveCard's answer; `facts`: what the open page said ({fields, filled}); `count`: the panel's one count from its report ({total, left}, A98) or null; `names`: the questions still to answer; `pageLeft`: one of them is finished in the live preview, so the band does not say "here"; `pressedAt`: when this window pressed Send and main has not said so yet.
 * -> {kind, tone, icon, moving, working, title, text, since, path: [{label, mark, time}]}. `working`: the app is at work, so nothing on the page may look like the person's turn.
 */
export function drawerStatus({background = {}, card = null, submitted = false, pressedAt = 0, facts = null, names = [], count = null, pageLeft = false} = {}) {
  const send = sendOf(background, pressedAt), kind = kindOf(background, card, send, submitted, names);
  const spam = kind === 'refused' && ['spam', 'check_failed'].includes(afterPressOf(background)), failedCheck = kind === 'refused' && afterPressOf(background) === 'check_failed';
  const pressed = ['sent', 'unknown', 'refused'].includes(kind) || pressedUnsure(background) || afterSendCheck(background) ? clock(background.humanSubmittedAt || background.submittedAt || background.refusedAt) : '';   // the person's own confirmed press is the one that counted, not an earlier refused one
  const labels = [word(kind === 'reopening' ? 'pathReopening' : 'pathFilled'), word('pathPressed'), word(failedCheck ? 'pathCheckFailed' : spam ? 'pathSpam' : 'pathAnswer')];
  // busy: an answer is still awaited, the site's on a Send or the store's on saving it: a spinner until it is known (owner, 22 Dec 2026: "can we show a loading state/spinner in the drawer?").
  const busy = kind === 'sending' || (!submitted && card?.kind === 'receipt' && !background.receiptWriteFailed);
  return {kind, ...LOOKS[kind], busy, working: WORKING.has(kind), ...words(kind, {background, card, send, facts, names, count, pageLeft}), since: kind === 'sending' ? send.at || 0 : 0,
    path: marks(kind, background, send).map((mark, at) => ({label: labels[at], mark, time: at === 1 ? pressed : ''}))};
}

/** The same status for a list row of `entry`, from what a row knows (no page read), so the row and the drawer agree; null for a Chrome session. */
export const rowStatus = (entry, pressedAt = 0) => (entry.background ? drawerStatus({background: entry.background, card: sessionCard(entry), pressedAt}) : null);
