// The one next step of an application that needs the person, and the section of Needs you it belongs to: the row's words, its button and its section all come from here, so they cannot disagree.
// Why (owner, 20 Dec 2026, via coordinator 27): the next step must be "very clear at any point"; "We should automate or if not, guide him with call to action button on what is next step";
// the sections are there to "pick up the low hang[ing] fruits... like the jobs that are very close/easy to get them sent". Every row's button looks the same, outlined (owner, 23 Dec 2026: "all the rows are equal").
// Pure: no window, no I/O. Guard: test/unit/renderer/next-step.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {codeWaits} from './code-asked.js';
import {fileStep, turnAction, emptyOptional} from './pipeline-stage.js';
import {askedHere, readinessOf} from './apply-readiness-view.js';
import {accountNeed} from './apply-triage-mode.js';
import {closedQuestions} from './live-card.js';
import {leftClosed, openHere, pageGone} from './application-state.js';
import {askedItems, readyDrafts} from './asked-items.js';
import {shownQuestion} from './full-question.js';
import {endingTitle} from './ending-words.js';
import {formGone} from './handed-words.js';
import {servedForm} from './server-form.js';
import {leftForPerson} from './left-for-person.js';
import {pressedUnsure, runOf, wasReady} from './ready-groups.js';

/** The sections of Needs you, in the order shown: a known single step, questions to answer, what to check or start again, then the jobs only checked. */
export const SECTIONS = ['one', 'answer', 'restart', 'start', 'reopening'];
// Every step and its section. Why a map and no fallback: a new step without a section fails its test instead of landing in a wrong place.
// Why (21 Dec 2026, via coordinator 27): a refused application is something to check, with no question to answer in the app, so it sits under Check or restart.
// Why-changed: Apply sat under Check or restart (owner, 21 Dec 2026) — owner, 22 Dec 2026, asked with choices: "Own section", a last one, "Not started yet" (A117: beside interrupted applications it read as one of them).
const SECTION_OF = {SolveCheck: 'one', SignIn: 'one', RenewLinkedin: 'one', MakeAccount: 'one', ConfirmEmail: 'one', EnterCode: 'one', ApplyByEmail: 'one', Tick: 'one', CheckFile: 'one', CheckFileAny: 'one', CheckFiles: 'one', FrontTab: 'one', ReviewSubmit: 'one',
  Answer: 'answer', AnswerNamed: 'answer', AnswerIt: 'answer', FinishForm: 'answer', StillAsks: 'answer', FormStillOpen: 'answer',
  ConfirmSent: 'restart', Refused: 'restart', Continue: 'restart', ReopenForm: 'restart', StartAgain: 'restart', ReadPage: 'restart', PostingClosed: 'restart', OpenPage: 'restart', OpenBrowser: 'restart', Apply: 'start', CancelRun: 'restart'};
export const STEPS = Object.keys(SECTION_OF);
/** The section of a step (a name of STEPS): 'one' | 'answer' | 'restart' | 'start' | 'reopening'. Throws for a step it does not know. */
export function sectionOf(step) {
  if (step === 'Reopening') return 'reopening';   // the app's own work (A265): no button, so it is not one of STEPS
  if (!Object.hasOwn(SECTION_OF, step)) throw new Error(`next-step: no section for the step ${step}`);
  return SECTION_OF[step];
}

// A CAPTCHA or bot check the person solves.
const isCheck = reason => reason.startsWith('captcha_') || reason === 'bot_check_unknown';   // words-ok: our own hand-off reason ids, not page knowledge
// The steps done on the form's own page: once that page is closed there is nothing left to do them on.
const ON_PAGE = new Set(['SolveCheck', 'SignIn', 'MakeAccount', 'Tick', 'FinishForm', 'CheckFile', 'CheckFileAny', 'CheckFiles', 'ReviewSubmit']);
// The page never confirmed that the file went in, so nothing was sent (lib/background-apply-words.js FILE_NOT_IN; guard: next-step.test.js). A file the person chose by hand has its own line (fileLeft), one line for one thing.
const fileOpen = held => !held.fileLeft && Array.isArray(held.held) && held.held.includes('file_not_in');   // words-ok: our own hold id, not page knowledge
const ON_FORM = new Set(['Answer', 'AnswerIt', 'FinishForm', 'ReviewSubmit']);   // steps that name nothing to answer: the file is what is left
// Why (A01, 20 Dec 2026, via sa): LinkedIn's own sign-in page ended the run. A fill inside LinkedIn's 24 h pause (lib/easy-apply-batch.js) is only handed back, so the sign-in is renewed now
// and the form is filled again after the pause. An unknown time of the hand-over counts as inside the pause.
const LINKEDIN_PAUSE_MS = 24 * 3600 * 1000;
const linkedinStep = (held, now) => (!held.handoffAt || now < held.handoffAt + LINKEDIN_PAUSE_MS ? ['RenewLinkedin', {}] : goOn(held));
// A form our servers filled whose answers are kept here (A118): one Continue, in the row and the drawer, never a Send with no page behind it. A page since opened here has a new reason.
const keptHere = held => servedForm(held) && held.kept === true && !!held.server?.saved;
// One our servers filled nothing of is filled here, from the saved answers (A270).
const emptyThere = held => servedForm(held) && held.server?.empty === true;
const ENDED = new Set(['stopped', 'cancelled']);   // words-ok: our own hand-off reason ids, not page knowledge
/**
 * Going on with a form that is gone, always the same application and one word for it (owner, 21 Dec 2026, on the picture: "Yes, as shown (Recommended)"): from what the app kept, else (`fresh`) from the saved answers and the kit.
 * `kept` is read at each draw: a Cancel, a send or 30 days drop the copy.
 */
// A325: `saidNo`, the person said its last Send did not go out (lib/not-sent.js).
// A331 (seen live in 0.9.112): a Continue the hidden browser did not answer says so on its row while it lasts (lib/fill-again.js marks it, a press that goes through clears it).
const goOnSaid = (item, held) => { const [again, more] = goOn(held); return [again, item?.stuck === 'browser' ? {...more, silent: true} : more]; };
const goOn = (held, stopped = false) => ['Continue', {...(held.kept === true ? {} : {fresh: true}), ...(stopped ? {stopped} : {}), ...(held.reason === 'not_sent' ? {saidNo: true} : {})}];   // words-ok: our own hand-off reason id
/**
 * The one step of a Needs you row: [step, values]. `facts`: turnAction's ({gone, ready, left, paused}), plus `closed`: a held form's page is known to be gone (pages/held-pages.js).
 * A pressed Submit with no confirmation wins over everything: any other step could send the application twice.
 */
export function nextStep(item, facts = {}, now = Date.now()) {
  const step = filledIfFull(stepOf(item, facts, now), item, facts);
  return namedWhole(pageGone(item, facts.closed) ? closedStep(item.background, step, facts) : step, item, facts);
}
// The step's question as a line says it: the whole wording when the report has it, else cut at a word with "…" (A231: the key's 120 letters were printed as if they were the question).
const namedWhole = ([name, values], item, facts) => [name, values.question ? {...values, question: shownQuestion((facts.form || item.background)?.full, values.question)} : values];
/**
 * The step of a form whose page is gone, as its drawer says it (live-card.js closedCard): Answer while a question the drawer has a box for is open, then Continue (A140, owner, 22 Dec 2026: "Answer, then Continue").
 * What only the page can take is asked once it is open again; a site's check is named as the reason, and only the person's press opens it (A136, owner, the same day: "Say why, wait for you"; since 24 Dec 2026 the app first fills it again once by itself, lib/background-continue.js, so this is what a second check leaves).
 */
function closedStep(held, step, {form = null, drafts = {}}) {
  if (step[0] === 'SolveCheck' || codeWaits(held)) return ['Continue', {siteCheck: true}];
  if (step[0] !== 'AnswerNamed') return ON_PAGE.has(step[0]) ? goOn(held) : step;
  const [next] = wasReady(held) ? [] : openHere(form || held, drafts);   // a form from Ready to send asks nothing on its closed card
  return next ? ['AnswerNamed', {question: next.label, count: leftClosed(form || held, drafts).length - 1}] : goOn(held);
}
// Why (21 Dec 2026, seen live, via coordinator 27): a run that ended before it filled anything said "Finish the fields that are left" on its row, with no field to finish, while its drawer said how it
// ended. These endings have one step, the drawer's own: open the page and apply there. The account, a mail and the page's own instructions keep the steps they have (pipeline-stage.js turnAction).
const NOTHING_FILLED = new Set(['other', 'no-form', 'site_broken', 'incomplete']);   // words-ok: our own ending ids (application-journey.js STUCK), not page knowledge
// A run nothing can go on from: its posting is closed, or its saved record cannot be read (lib/run-unreadable.js), which only the person ends.
const ONLY_STEP = {posting_gone: ['PostingClosed', {}], run_unreadable: ['CancelRun', {}], kit_unread: ['Continue', {kitUnread: true}]};   // kit_unread: nothing was filled, only trying again is left   // words-ok: our own hand-off reason ids, not page knowledge
/** The site's own check is open on the filled form (A166): the row's one step, as in its drawer (A195, 22 Dec 2026: the row said Answer where the drawer said Solve the check). */
const checkStands = (held, facts) => facts.form?.check === true && !facts.gone && !facts.closed && !held.submittedAt;
/** The step of a page that stands behind a check or a sign-in, or null. */
function wallStep(held, reason, now, facts) {
  if (codeWaits(held)) return ['EnterCode', {here: true}];   // typed in the drawer (pages/code-step.js), not on the site
  if (isCheck(reason) || held.ownBrowser === 'shown') return ['SolveCheck', {}];   // 3/4: moved to Jobadabra's own browser, the check is still the person's step there
  if (reason === 'linkedin_signed_out') return linkedinStep(held, now);   // words-ok: our own hand-off reason id, not page knowledge
  if (reason === 'sign_in_required') return ['SignIn', {}];   // words-ok: our own hand-off reason id, not page knowledge
  return checkStands(held, facts) ? ['SolveCheck', {}] : null;
}
// "Filled" only on the page's own count of 0 left (owner, 23 Dec 2026: "Yes, ship it (Recommended)"): an unknown count, or one above 0, stays FinishForm.
const full = (form, facts) => !facts.left && Number(form?.count?.total) > 0 && !form.count.left;
const filledIfFull = (step, item, facts) => (step[0] === 'FinishForm' && full(facts.form || item.background, facts) ? ['ReviewSubmit', emptyOptional(facts.form)] : step);
/** No page is open for it, whatever it asked before: a copy kept here goes on from it (A118), and one that never left the queue starts. */
const noPageYet = (held, reason) => keptHere(held) || emptyThere(held) || reason === 'not_started';   // words-ok: our own hand-off reason id, not page knowledge
// Why (A333, 24 Dec 2026, seen live): a form our servers filled came back with "1 left" and Continue, its question unnamed. The questions the server names (lib/review.js noteServed) are
// asked here first, like any closed form's; Continue then puts the answers into the kept form.
function noPageStep(held, facts) {
  const [next] = keptHere(held) && facts.form?.served === true ? openHere(facts.form, facts.drafts) : [];
  return next ? ['AnswerNamed', {question: next.label, count: leftClosed(facts.form, facts.drafts).length - 1}] : goOn(held);
}
function stepOf(item, facts, now) {
  const held = item?.background || {}, reason = String(held.reason || '');
  if (held.reopeningNeeds) return ['Reopening', {}];   // A265: nothing is asked until its page is back
  if (pressedUnsure(runOf(item))) return turnAction(item, facts);   // a pressed Send: "was it sent?", or what the open form still asks (pipeline-stage.js)
  if (Object.hasOwn(ONLY_STEP, reason)) return ONLY_STEP[reason];
  if (noPageYet(held, reason)) return noPageStep(held, facts);
  if (ENDED.has(reason)) return goOn(held, reason === 'stopped' && (held.stopSource || item.stopSource) === 'user');   // "You stopped it" only when the person pressed Stop (application-journey.js stopSource)
  const wall = wallStep(held, reason, now, facts);
  if (wall) return wall;
  if (reason === 'no_form') return ['OpenBrowser', {ending: item.stuck || 'no-form'}];   // words-ok: our own hand-off reason id, not page knowledge
  if (!item?.background && !facts.gone && NOTHING_FILLED.has(item?.stuck)) return ['OpenPage', {ending: item.stuck}];   // a closed tab is reopened first, as the drawer says
  const [step, values] = turnAction(item, facts);
  // A held or closed form names its first question whenever it knows one. One that names none, with or without a count of empty fields, has nothing to answer in the app: its page is
  // finished by hand (sa, 20 Dec 2026).
  if (['Answer', 'AnswerIt'].includes(step) && item?.background) {
    // The same split as the row and the drawer: what only the page can take is not named here (owner, 21 Dec 2026: "Yes, ship it (Recommended)").
    const items = askedItems(facts.form || held), pageOnly = new Set(items.filter(each => each.kind === 'page').map(each => each.label)), named = closedQuestions(facts.form || held).filter(label => !pageOnly.has(label));
    // Why (A105, 0.9.85 live): the row said 2 questions where its drawer listed 3. The number is the drawer's own list, the page's fields included.
    if (named.length) return ['AnswerNamed', {question: named[0], count: Math.max(items.length, named.length) - 1}];
    return fileOpen(held) ? ['CheckFiles', {}] : ['FinishForm', values];
  }
  if (ON_FORM.has(step) && fileOpen(held)) return ['CheckFiles', {}];
  return step === 'Continue' || (step === 'StartAgain' && item?.background) ? goOnSaid(item, held) : [step, values];   // a hidden-browser application is never started a second time
}

const ANSWERS = new Set(['Answer', 'AnswerNamed', 'AnswerIt', 'StillAsks']);   // three ways to know what is asked, one thing to do
export const WORKING = new Set(['Sending', 'Reopening']);   // the app's own work on a Ready to send row: nothing to press
/** The words of a step's one button, the same on the row and in the drawer. `step`: [name, values] of nextStep or readyStep; '' when there is nothing to press. */
// A whole form is finished there, whatever is left in it: one word for it everywhere (owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)").
const WHOLE_FORM = new Set(['CheckFile', 'CheckFileAny', 'CheckFiles']);
const BUTTON_AS = {CancelRun: 'pagesSessionStates.cancelApplication', OpenPage: 'pagesCommon.openChrome'};   // steps whose button has its words elsewhere
/** A step [name, values] -> its button's words, '' while the app is working. Every way to answer says Answer; a whole form, files included, says Finish the form. */
export const buttonOf = ([step]) => (WORKING.has(step) ? '' : BUTTON_AS[step] ? t(BUTTON_AS[step]) : t(`pagesNextStep.button${ANSWERS.has(step) ? 'Answer' : WHOLE_FORM.has(step) ? 'FinishForm' : step === 'ReadDraft' ? 'ReviewSend' : step}`));
const LINE_AS = {CancelRun: 'StartAgain'};   // a step said in another step's words
const namedLine = ({count, question}) => (count ? t('pagesNextStep.lineNamedMore', {count: count + 1, question}) : t('pagesNextStep.lineNamed', {question}));
/** The row's one line for a step: what is left, with the first question by name when it is known. */
export const lineOf = step => (step[1].kitUnread ? t('helperTail.kitUnreadTitle') : step[1].here ? t('pagesReadyReview.codeTitle') : step[1].saidNo && !step[1].fresh ? t('pagesReadyTab.notSentNote', {button: t('pagesNextStep.buttonContinue')}) : stepLine(step));
function stepLine([step, values]) {
  if (values.ending || step === 'OpenPage') return endingTitle(values.ending);
  if (step === 'ReadDraft') return t(`pagesNextStep.lineReadDraft${values.count ? 'More' : ''}`, {question: values.question, count: values.count + 1});
  if (step === 'StillAsks') return t(`pagesNextStep.lineStillAsks${values.count > 1 ? 'More' : ''}`, values);
  if (values.siteCheck) return t('pagesNextStep.lineContinueCheck', {button: buttonOf([step])});
  if (step !== 'AnswerNamed') {
    const line = t(`pagesNextStep.line${values.fresh ? 'ContinueSaved' : values.check ? 'ApplyCheck' : values.account ? 'ApplySignIn' : LINE_AS[step] || step}`, values);
    return values.stopped ? `${t('pagesNextStep.youStopped')} ${line}.` : line;   // two sentences, so the second ends with its stop too
  }
  return namedLine(values);
}

const REOPENING = new Set(['queued', 'preflight', 'filling']);   // words-ok: our own states of a form whose kept copy is being reopened (lib/kept-forms.js)
/**
 * The one step of a Ready to send row: [step, values]; Sending and Reopening are the app's own work and have no button (buttonOf: ''). `facts`: nextStep's, plus `sending`: its Submit was just
 * pressed in the drawer. Why-changed: one whose page was gone opened in the person's browser (18 Dec 2026) — owner, 21 Dec 2026: "We should never have to 'Open in my browser' because this opens the session from scrtach". It goes on here and keeps its place (lib/background-apply-store.js carryOn).
 */
export function readyStep(item, facts = {}) {
  const held = item?.background || {};
  if (pressedUnsure(held)) return turnAction(item, facts);
  if (keptHere(held)) return goOn(held);
  if (held.state !== 'ready_for_review' && !facts.sending && leftForPerson(held.reason)) return nextStep(item, facts);   // something is left for the person: a Needs you row (ready-groups.js wasReady), never "only Send is left"
  if (held.state === 'ready_for_review' && !facts.sending && checkStands(held, facts)) return ['SolveCheck', {}];
  if (wasReady(held) && held.state === 'ready_for_review' && !facts.sending && held.fileLeft) return fileStep(held);   // their own file first: it may not be in the form
  if (held.state === 'ready_for_review' && !facts.sending && fileOpen(held)) return ['CheckFiles', {}];   // a file of ours the form did not take: it would go without it
  const drafts = facts.sending ? [] : readyDrafts(held, facts.form);
  if (drafts.length) return namedWhole(['ReadDraft', {question: drafts[0], count: drafts.length - 1}], item, facts);
  if (!wasReady(held) || held.state === 'ready_for_review') return [facts.sending ? 'Sending' : 'ReviewSend', {}];
  if (formGone(held)) return goOn(held);
  if (REOPENING.has(held.state)) return ['Reopening', {}];
  return nextStep(item, facts);
}

/** The one step of a job that was checked but not started, from its stored check (`read`): the first question it has no answer for, else Apply, which starts it as its Jobs row does; `check` / `account`: the site was seen asking for a check / a sign-in.
 * Why-changed: it said Sign in, Solve the check or Open form, and nothing was open to do that on — owner, 21 Dec 2026, on the picture: "Yes, as shown (Recommended)", and for a sign-in: "Say it needs a sign-in (Recommended)". */
export function jobStep(read) {
  if (read?.captcha === true) return ['Apply', {check: true}];   // words-ok: the read's own flag, not page knowledge
  if (accountNeed(read)?.why) return ['Apply', {account: true}];
  const missing = readinessOf(read).blocked ? null : askedHere(read);
  return missing ? ['AnswerNamed', {question: missing.first.label, count: missing.count - 1}] : ['Apply', {}];
}

/** How much is left for the person: the questions of an Answer step, else one action; a form nobody could read into questions comes last. */
export const workOf = ([step, values]) => (['Answer', 'FinishForm'].includes(step) ? values.count || 1 : step === 'Apply' ? Infinity : step === 'AnswerNamed' ? (values.count || 0) + 1 : 1);
const byWork = (a, b) => { const x = workOf(a.step), y = workOf(b.step); return x === y ? 0 : x - y; };   // Infinity - Infinity is not a number
const best = fit => (Number.isFinite(fit) ? fit : -1);
/**
 * The rows of Needs you in their sections: [{name, rows: [{item, step, fit}]}], the easiest section first and no empty one. Inside a section the least work comes first, then the best fit;
 * in 'restart' an application that may already be sent comes before the rest (a second send is the risk). `entries`: [{item, step, fit}], `step` as nextStep answers it.
 */
export function needSections(entries = []) {
  const rank = ({step}) => (step[0] === 'ConfirmSent' ? 0 : 1);
  return SECTIONS.map(name => ({name, rows: entries.filter(({step}) => sectionOf(step[0]) === name)
    .sort((a, b) => rank(a) - rank(b) || byWork(a, b) || best(b.fit) - best(a.fit))})).filter(({rows}) => rows.length);
}
