// The one next step of an application that needs the person, and the section of Needs you it belongs to: the row's words, its button and its section all come from here, so they cannot disagree.
// Why (owner, 20 Dec 2026, via coordinator 27): the next step must be "very clear at any point"; "We should automate or if not, guide him with call to action button on what is next step";
// the sections are there to "pick up the low hang[ing] fruits... like the jobs that are very close/easy to get them sent". On the renders he chose "B, every button orange".
// Pure: no window, no I/O. Guard: test/unit/renderer/next-step.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {turnAction} from './pipeline-stage.js';
import {closedQuestions} from './live-card.js';
import {pressedUnsure} from './ready-groups.js';

/** The sections of Needs you, in the order shown: one action finishes it, questions to answer, then what to check or start again. */
export const SECTIONS = ['one', 'answer', 'restart'];
// Every step and its section. Why a map and no fallback: a new step without a section fails its test instead of landing in a wrong place.
const SECTION_OF = {SolveCheck: 'one', SignIn: 'one', MakeAccount: 'one', ConfirmEmail: 'one', Tick: 'one', FrontTab: 'one', ReviewSubmit: 'one',
  Answer: 'answer', AnswerNamed: 'answer', AnswerIt: 'answer', FinishForm: 'answer',
  ConfirmSent: 'restart', Continue: 'restart', FillAgain: 'restart', ReopenForm: 'restart', StartAgain: 'restart', ReadPage: 'restart', PostingClosed: 'restart'};
export const STEPS = Object.keys(SECTION_OF);
/** The section of a step (a name of STEPS): 'one' | 'answer' | 'restart'. Throws for a step it does not know. */
export function sectionOf(step) {
  if (!Object.hasOwn(SECTION_OF, step)) throw new Error(`next-step: no section for the step ${step}`);
  return SECTION_OF[step];
}

// A CAPTCHA or bot check the person solves, and a sign-in wall (the employer's, or LinkedIn's own sign-in that ran out).
const isCheck = reason => reason.startsWith('captcha_') || reason === 'bot_check_unknown';   // words-ok: our own hand-off reason ids, not page knowledge
const SIGN_INS = new Set(['sign_in_required', 'linkedin_signed_out']);   // words-ok: our own hand-off reason ids, not page knowledge
const ENDED = new Set(['stopped', 'cancelled']);   // words-ok: our own hand-off reason ids, not page knowledge
/** Going on with a form that is gone: from what the app kept, else from an empty form. `kept` is read at each draw: a Cancel, a send or 30 days drop the copy. */
const goOn = held => (held.kept === true ? ['Continue', {}] : ['FillAgain', {}]);
/**
 * The one step of a Needs you row: [step, values]. `facts`: turnAction's ({gone, ready, left, paused}), plus `ticks`: how many of the `left` fields are agreements only the person can tick.
 * A pressed Submit with no confirmation wins over everything: any other step could send the application twice.
 */
export function nextStep(item, facts = {}) {
  const held = item?.background || {}, reason = String(held.reason || '');
  if (pressedUnsure(held)) return ['ConfirmSent', {}];
  if (reason === 'posting_gone') return ['PostingClosed', {}];   // words-ok: our own hand-off reason id, not page knowledge
  if (ENDED.has(reason)) return goOn(held);
  if (isCheck(reason)) return ['SolveCheck', {}];
  if (SIGN_INS.has(reason)) return ['SignIn', {}];
  if (facts.ticks > 0 && facts.ticks === facts.left) return ['Tick', {count: facts.ticks}];
  const [step, values] = turnAction(item, facts);
  // A held form that counts empty fields but names none has nothing to answer in the app: its page is finished by hand (sa, 20 Dec 2026).
  if (step === 'Answer' && item?.background && !closedQuestions(facts.form || held).length) return ['FinishForm', {count: values.count}];
  return step === 'FillAgain' ? goOn(held) : [step, values];
}

const ANSWERS = new Set(['Answer', 'AnswerNamed', 'AnswerIt']);   // three ways to know what is asked, one thing to do
/** The words of a step's one button, the same on the row and in the drawer. `step`: [name, values] of nextStep. */
export const buttonOf = ([step]) => t(`pagesNextStep.button${ANSWERS.has(step) ? 'Answer' : step}`);
/** The row's one line for a step: what is left, with the first question by name when it is known. */
export function lineOf([step, values]) {
  if (step !== 'AnswerNamed') return t(`pagesNextStep.line${step}`, values);
  return values.count ? t('pagesNextStep.lineNamedMore', {count: values.count + 1, question: values.question}) : t('pagesNextStep.lineNamed', {question: values.question});
}

/** How much is left for the person: the questions of an Answer step, else one action. */
const workOf = ([step, values]) => (['Answer', 'FinishForm'].includes(step) ? values.count || 1 : step === 'AnswerNamed' ? (values.count || 0) + 1 : 1);
const best = fit => (Number.isFinite(fit) ? fit : -1);
/**
 * The rows of Needs you in their sections: [{name, rows: [{item, step, fit}]}], the easiest section first and no empty one. Inside a section the least work comes first, then the best fit;
 * in 'restart' an application that may already be sent comes before the rest (a second send is the risk). `entries`: [{item, step, fit}], `step` as nextStep answers it.
 */
export function needSections(entries = []) {
  const rank = ({step}) => (step[0] === 'ConfirmSent' ? 0 : 1);
  return SECTIONS.map(name => ({name, rows: entries.filter(({step}) => sectionOf(step[0]) === name)
    .sort((a, b) => rank(a) - rank(b) || workOf(a.step) - workOf(b.step) || best(b.fit) - best(a.fit))})).filter(({rows}) => rows.length);
}
