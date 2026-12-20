// Applying as a pipeline (owner, 17 Dec 2026: "different tabs … kind of a pipeline. The ones that needs my action should be a separate column/tab"; "make it clear for the
// users which is working by itself, which is applied, which needs his action"): every application is in exactly one stage, read from the state the list already shows.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {aboutToSend, dockBucket, isLive, isSubmitted, sessionReview, sessionState} from './session-state.js';
import {readSessionMessage} from './session-message.js';
import {formGone as appClosedForm} from './handed-words.js';
import {filledAhead, pressedUnsure, wasReady} from './ready-groups.js';
import {closedQuestions} from './live-card.js';

/** The stages in their order: the app at work, the person's turn, filled ahead and waiting to go, sent. Each has its own name, icon and tone (owner via 27, 17 Dec 2026). */
export const STAGES = [
  {name: 'filling', icon: 'pulse', tone: 'info'},
  {name: 'needs', icon: 'bell', tone: 'warn'},
  {name: 'ready', icon: 'send', tone: 'neutral'},
  {name: 'sent', icon: 'check-circle', tone: 'good'},
];
/**
 * Which stage a session of the Applying list is in: 'ready' (filled ahead, only Submit left: Ready to send's own row), 'filling' (the app works or waits its turn: nothing for the person), 'needs' (the person acts: a question, a review, a
 * hand-over, a sign-in, a closed form tab, a Stop, a form ready for Submit, a Submit pressed and not confirmed) or 'sent' (submitted). Never null: an ended session left in the
 * list is the person's to restart or close, so it is in 'needs'.
 * @param {object} item a session of the list
 * @param {(item: object) => boolean} gone whether the item's Chrome tab was closed
 * @param {boolean} formReady whether its form is judged ready to submit
 * @param {boolean} paused whether Chrome paused its tab while its fill or a Use runs (session-state.js chromePaused): the person brings it to the front
 * @param {boolean} formShown whether its Chrome tab reported a form (pages/session-needs.js reviewStates, session-summary.js formCounts hasForm): what the drawer counts from
 * @returns {'filling'|'needs'|'ready'|'sent'}
 */
export function pipelineStage(item, gone = () => false, formReady = false, paused = false, formShown = false) {
  if (isSubmitted(item) || item?.background?.state === 'receipt_confirmed') return 'sent';
  if (wasReady(item?.background)) return 'ready';   // reached Ready to send: only forward from there (owner, 18 Dec 2026, "Only forward"); its row says what it waits on (readyAction)
  if (pressedUnsure(item?.background)) return 'needs';   // "Did you send this application?" is the person's answer
  if (appClosedForm(item?.background)) return 'needs';   // the app closed with its hidden browser: no page waits at Ready, the person fills it again
  if (filledAhead(item?.background)) return 'ready';
  if (item?.background?.state === 'queued') return 'filling';   // waits its turn in the batch: still the app's
  if (aboutToSend(item)) return 'filling';   // Full automation counting down to its own Submit, or pressing it: nothing for the person (its drawer has Stop)
  if (paused) return 'needs';   // Chrome paused its tab: the fill waits for the person to bring it to the front (19 Dec 2026)
  const bucket = dockBucket(item, gone);
  // Why (the owner's 0.9.71 retest, A03, via coordinator 27: 9fin "stayed under Filling with 'nothing to do'" while its drawer asked one answer, then said "Ready: submit in Chrome"; "Row, badge
  // and drawer must come from one validated state"): a Chrome form whose fill ended with its form reported is the person's turn, as its drawer says, never Filling.
  if (bucket === 'active' && sessionState(item, formReady)[1] !== 'good' && !fillEnded(item, formShown)) return 'filling';   // green = ready to submit: the person's press
  return 'needs';
}
/** A Chrome form (the extension's own fill, no AI takeover) whose fill ended and whose tab reported its form: what is left is the person's (the drawer's list or its Submit). */
const fillEnded = (item, formShown) => formShown && (item?.kind === 'form' || item?.inChrome === true) && item.status === 'done' && !item.background;
const REOPENING = new Set(['queued', 'preflight', 'filling']);   // a form from Ready to send in these states is its kept copy being reopened (lib/kept-forms.js)
/**
 * What a Ready to send row waits on, as its words, or '' when it is filled and only Submit is left (the row's Review says that). `sending`: its Submit was just pressed in the drawer;
 * `form`: the form's own state (pages/session-needs.js reviewStates: pending, missing), where its questions are (Codex review on #4917: the background object carries none).
 * Why (owner, 18 Dec 2026, via coordinator 27, "Only forward"): a form from Ready to send never moves back to Needs you or Filling; its row says what it waits on instead.
 */
export function readyLine(item, {sending = false, form = null} = {}) {
  const held = item?.background || {};
  if (!wasReady(held)) return '';
  if (pressedUnsure(held)) return t('pagesPipeline.readyConfirm');
  if (appClosedForm(held)) return t('pagesPipeline.readyGone');
  if (REOPENING.has(held.state)) return t('pagesPipeline.readyReopening');
  if (held.fileLeft && !sending) return held.fileLeft === true ? t('pagesPipeline.readyFileAny') : t('pagesPipeline.readyFile', {name: held.fileLeft});
  if (held.state === 'ready_for_review') return sending ? t('pagesPipeline.readySending') : '';
  const named = closedQuestions(form || held).length;
  return named ? t('pagesPipeline.readyAnswer', {count: named}) : t('pagesPipeline.readyFinish');
}
/** "Answer N questions" when there are any, else `otherwise`'s line. */
const answerOr = (count, otherwise) => (count ? ['Answer', {count}] : [otherwise, {}]);
// Why (A01, the 0.9.71 retest, via coordinator 27; owner: "Build it, show me first"): "answer 1 question" named no question; the row names the first one by its own label, plus how many more.
const namedOr = (questions, otherwise) => (questions.length ? ['AnswerNamed', {question: questions[0], count: questions.length - 1}] : [otherwise, {}]);
/** A field's label as a button's short name: without its bracketed parts and its end marks ("Expected annual salary (GBP) *" → "Expected annual salary"); a label that is all brackets keeps itself. */
export function shortQuestion(label) {
  const short = String(label || '').replace(/\s*[([{][^)\]}]*[)\]}]/g, ' ').replace(/[\s*:?.!¿¡]+$/u, '').replace(/\s+/g, ' ').trim();
  return short || String(label || '').trim();
}
/** What comes before anything its page says: the form the app closed (sa's closed form; owner, 18 Dec 2026), or a file they chose by hand that is not known to be in the reopened form
 * (lib/kept-files.js; by its name, or with none when the list cannot be read): nothing is sent by itself until it is. Null for neither. */
function beforePage(held, named) {
  if (appClosedForm(held)) return answerOr(named, 'FillAgain');
  if (!held.fileLeft) return null;
  return held.fileLeft === true ? ['CheckFileAny', {}] : ['CheckFile', {name: held.fileLeft}];
}
/** How many questions a Claude session's own message asks (0 without one). */
const askedCount = item => (item.question ? readSessionMessage(item.question).needs.length : 0);
/**
 * What the person does next on a Needs you row, as an action (owner, 17 Dec 2026: "use action verbs … 'Your turn: answer 1 question', 'Your turn: review and submit'"): [key, values]
 * of pagesPipeline.do<Key>, read from the session's facts in one order, the first that holds wins. `facts` = {gone: its Chrome tab was closed, ready: its form judged ready to
 * submit, left: required fields the form still has empty (session-summary.js formCounts, the drawer's own count), form: the drawer's form report, whose named questions lead}.
 * @returns {[string, object]}
 */
export function turnAction(item, {gone = false, ready = false, left = 0, paused = false, form = null} = {}) {
  const held = item?.background || {};
  if (pressedUnsure(held)) return ['ConfirmSent', {}];
  // Why (A01, the 0.9.71 retest; owner, 19 Dec 2026, "Ship it (Recommended)" on the row render): the questions a background form still names lead its row, by name, as the drawer asks each one.
  const questions = closedQuestions(form || held), named = questions.length;   // the drawer's own form report first (session-live.js asksBlock reads the same), else the stored state
  const before = beforePage(held, named);
  if (before) return before;
  if (gone) return ['ReopenForm', {}];
  if (paused) return ['FrontTab', {}];   // Chrome paused the tab while its fill or a Use runs
  if (['stopped', 'ai_stopped'].includes(item.stuck) || (!isLive(item) && !['done', 'input'].includes(item.status))) return ['StartAgain', {}];
  if (item.stuck === 'account' || item.accountState === 'refused') return [item.accountStep === 'sign_in' || item.accountState === 'refused' ? 'SignIn' : item.accountNeeds ? 'FinishForm' : 'MakeAccount', {}];
  if (item.stuck === 'email') return ['ConfirmEmail', {}];
  if (item.stuck === 'told') return ['ReadPage', {}];
  if (ready || held.state === 'ready_for_review' || sessionReview(item, ready)) return ['ReviewSubmit', {}];
  if (named) return namedOr(questions, 'FinishForm');   // the questions the drawer asks, by name (A01), before the form's own count of empty fields
  if (left > 0) return ['Answer', {count: left}];
  if (item.status === 'input') return answerOr(askedCount(item), 'AnswerIt');
  return ['FinishForm', {}];
}
/**
 * The row's one action on a held form with named questions (A01): "Answer <short name>" for one, "Answer N questions" for more; `question` is the field the drawer opens on.
 * -> {label, question}, or null when the row's action is anything else (a pressed Submit, a closed page, a sign-in, an unnamed field) or the form is in the person's Chrome.
 */
export function rowAnswer(item, facts = {}) {
  if (!item?.background) return null;   // only a held form's drawer has the answer boxes to open on; a form in the person's Chrome is answered there
  const [key, values] = turnAction(item, facts);
  if (key !== 'AnswerNamed') return null;
  return {label: values.count ? t('pagesPipeline.answerMany', {count: values.count + 1}) : t('pagesPipeline.answerOne', {name: shortQuestion(values.question)}), question: values.question};
}
/** The row's one line that says who acts next (owner via 27: "Working on it — nothing to do", "Your turn: <action>"); `label` is the row's state words (sessionLabel), `facts` as turnAction. */
export function nextLine(stage, label, item = {}, facts = {}) {
  if (stage === 'filling') return t('pagesPipeline.working', {state: label});
  const [key, values] = turnAction(item, facts);
  return t('pagesPipeline.yourTurn', {action: t(`pagesPipeline.do${key}${key === 'AnswerNamed' && values.count ? 'More' : ''}`, values)});
}
/** How many are in each stage of a list of sessions: {filling, needs, ready, sent}. */
export function stageCounts(items, gone = () => false, formReady = () => false, paused = () => false, formShown = () => false) {
  const count = {filling: 0, needs: 0, ready: 0, sent: 0};
  for (const item of items || []) count[pipelineStage(item, gone, formReady(item), paused(item), formShown(item))]++;
  return count;
}
