// Applying as a pipeline (owner, 17 Dec 2026: "different tabs … kind of a pipeline. The ones that needs my action should be a separate column/tab"; "make it clear for the
// users which is working by itself, which is applied, which needs his action"): every application is in exactly one stage, read from the state the list already shows.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {MAIL_NEEDS} from './account-mail.js';
import {aboutToSend, dockBucket, isLive, isSubmitted, sessionReview, sessionState} from './session-state.js';
import {readSessionMessage} from './session-message.js';
import {formGone as appClosedForm} from './handed-words.js';
import {filledAhead, pressedForm, pressedMoved, pressedRefused, pressedUnsure, runOf, wasReady} from './ready-groups.js';
import {closedQuestions} from './live-card.js';
import {askedItems} from './asked-items.js';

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
  if (pressedMoved(item?.background)) return 'sent';   // the page went on after Send: Sent, "not confirmed yet" (A63/A65)
  if (wasReady(item?.background)) return 'ready';   // reached Ready to send and nothing is left for the person (owner, 21 Dec 2026: ready-groups.js wasReady)
  if (pressedUnsure(runOf(item))) return 'needs';   // "Did you send this application?" is the person's answer
  if (appClosedForm(item?.background)) return 'needs';   // the app closed with its hidden browser: no page waits at Ready, the person fills it again
  if (filledAhead(item?.background)) return 'ready';
  if (item?.background?.reopeningNeeds) return 'needs';   // A265: it waited for the person and only its page is being reopened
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
/** "Answer N questions" when there are any, else `otherwise`'s line. */
const answerOr = (count, otherwise) => (count ? ['Answer', {count}] : [otherwise, {}]);
// Why (A01, the 0.9.71 retest, via coordinator 27; owner: "Build it, show me first"): "answer 1 question" named no question; the row names the first one by its own label ("Expected annual salary"), plus how many more: `all`, what the drawer lists, the ones only the page can take included (A105, 22 Dec 2026: the row said 2, the drawer listed 3).
const namedOr = (questions, otherwise, all = questions.length) => (questions.length ? ['AnswerNamed', {question: questions[0], count: all - 1}] : [otherwise, {}]);
/**
 * The step of a file the person chose by hand that is not known to be in the reopened form (lib/kept-files.js): check it, by its name, or with none when the list cannot be read. Null without one.
 * Nothing is sent by itself until it is there.
 */
export const fileStep = held => (!held?.fileLeft ? null : held.fileLeft === true ? ['CheckFileAny', {}] : ['CheckFile', {name: held.fileLeft}]);
/** How many questions a Claude session's own message asks (0 without one). */
const askedCount = item => (item.question ? readSessionMessage(item.question).needs.length : 0);
/** The step an employer account asks of the person: type its code, confirm its mail, sign in, make it, or finish its form; '' when the account asks nothing. */
function accountTurn(item) {
  if (item.accountState === 'confirm' && !['form', 'window'].includes(item.stage)) return item.accountNeeds === MAIL_NEEDS.code ? 'EnterCode' : 'ConfirmEmail';   // the account is made and the site waits for its mail; past the account page the form leads (lib/application-journey.js journeyStep)
  if (item.stuck === 'account' || item.accountState === 'refused') return item.accountStep === 'sign_in' || item.accountState === 'refused' ? 'SignIn' : item.accountNeeds ? 'FinishForm' : 'MakeAccount';
  return '';
}
/**
 * The named questions of a row, [{label, kind}]: a hidden-browser form's are the drawer's own list (asked-items.js), agreements too (the row once said 4 where the drawer asked 5, A01);
 * the drawer's report first, else the stored state.
 */
const askedOn = (item, form) => {
  const state = form || item?.background || {};
  return item?.background ? askedItems(state).filter(one => !one.unnamed) : closedQuestions(state).map(label => ({label, kind: 'text'}));
};
/** The step of a form still open after Send: its first question by name (and how many), else only that the site kept it open. */
const stillAsks = questions => (questions.length ? ['StillAsks', {question: questions[0], count: questions.length}] : ['FormStillOpen', {}]);
/**
 * What the person does next on a Needs you row, as an action (owner, 17 Dec 2026: "use action verbs … 'Your turn: answer 1 question', 'Your turn: review and submit'"): [key, values]
 * of pagesPipeline.do<Key>, read from the session's facts in one order, the first that holds wins. `facts` = {gone: its Chrome tab was closed, ready: its form judged ready to
 * submit, left: required fields the form still has empty (session-summary.js formCounts, the drawer's own count), form: the drawer's form report, whose named questions lead}.
 * @returns {[string, object]}
 */
// Why (A302, seen live 24 Dec 2026): two optional questions stood empty on a full form and the row said "All filled". They never block; their number goes with the step (step-mark.js).
export const emptyOptional = form => (form?.optional?.length ? {optional: form.optional.length} : {});
export function turnAction(item, {gone = false, ready = false, left = 0, paused = false, form = null} = {}) {
  const held = runOf(item) || {};
  // Why (21 Dec 2026, owner via coordinator 27, A63/A65): after a Send the form is still there: the row says what it still asks (the page's own questions), never a second automatic send. Anything else is the person's question "was it sent?".
  if (pressedRefused(held)) return ['Refused', {}];
  if (pressedUnsure(held)) return pressedForm(held) ? stillAsks(askedOn(item, form).map(one => one.label)) : ['ConfirmSent', {}];
  // Why (A01, the 0.9.71 retest; owner, 19 Dec 2026, "Ship it (Recommended)" on the row render): the questions a background form still names lead its row, by name, from the drawer's own list, so an agreement is counted too.
  const asked = askedOn(item, form);
  const questions = asked.map(one => one.label), named = questions.length;
  if (appClosedForm(held)) return answerOr(named, 'Continue');   // sa's closed form (owner, 18 Dec 2026): no page is left to review or submit
  if (held.fileLeft) return fileStep(held);
  if (item.stuck === 'email') return ['ApplyByEmail', {}];   // the posting takes applications by email, the drawer gives the address (lib/application-journey.js invariant 7); it was read as "confirm the email", and a closed tab as "reopen the form", which it never had
  if (gone) return ['ReopenForm', {}];
  if (paused) return ['FrontTab', {}];   // Chrome paused the tab while its fill or a Use runs
  if (['stopped', 'ai_stopped'].includes(item.stuck) || (!isLive(item) && !['done', 'input'].includes(item.status))) return ['StartAgain', {}];
  const account = accountTurn(item);
  if (account) return [account, {}];
  if (item.stuck === 'told') return ['ReadPage', {}];
  if (ready || held.state === 'ready_for_review' || sessionReview(item, ready)) return ['ReviewSubmit', emptyOptional(form)];
  if (named === 1 && asked[0].kind === 'tick') return ['Tick', {question: questions[0], count: 1}];
  // Only what the drawer can answer is named; a form whose questions only the page takes is finished there, as its drawer says (owner, 21 Dec 2026: "Yes, ship it (Recommended)").
  if (named) return namedOr(asked.filter(one => one.kind !== 'page').map(one => one.label), 'FinishForm', named);   // the questions the drawer asks, by name (A01), before the form's own count of empty fields
  if (left > 0) return ['Answer', {count: left}];
  if (item.status === 'input') return answerOr(askedCount(item), 'AnswerIt');
  return ['FinishForm', {}];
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
