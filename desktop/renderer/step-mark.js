// What a job's row shows of its next step, on every screen: a small icon and two or three words when there is something particular to do or know, else nothing. The whole sentence is the tooltip (next-step.js lineOf).
// Why (owner, 23 Dec 2026, of "Goes on with your saved answers and CV" on a row): "what is that text/label/badge... ? COnfusing", "Let's use icons if that means something very specific all the times".
// So one icon has one meaning on every row. Pure: no window, no I/O. Guard: test/unit/renderer/step-mark.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {lineOf} from './next-step.js';

/** Each meaning and its one icon (icons.js). */
export const MEANS = {question: 'chat', fields: 'edit', check: 'shield', signin: 'key', email: 'mail', file: 'paperclip', read: 'eye', byHand: 'external', unsure: 'help', unfilled: 'alert', refused: 'x-circle', filled: 'send', working: 'refresh', notSent: 'info'};
// Every step with a mark: [meaning, words, tone]. A step that is not here is said by its button alone (UNMARKED), and the guard fails for one that is in neither.
const MARKS = {
  Answer: ['question', 'questions'], AnswerNamed: ['question', 'questions'], StillAsks: ['question', 'questions'], AnswerIt: ['question', 'asks'],
  FormStillOpen: ['fields', 'fields'], FinishForm: ['fields', 'fields'], Tick: ['fields', 'tick'],
  SolveCheck: ['check', 'check'], SignIn: ['signin', 'signIn'], RenewLinkedin: ['signin', 'linkedin'], MakeAccount: ['signin', 'account'],
  ConfirmEmail: ['email', 'confirm'], EnterCode: ['email', 'code'], ApplyByEmail: ['email', 'byEmail'],
  CheckFile: ['file', 'file'], CheckFileAny: ['file', 'file'], CheckFiles: ['file', 'file'],
  ReadDraft: ['read', 'read'], ReadPage: ['read', 'page'], OpenPage: ['byHand', 'byHand'], OpenBrowser: ['byHand', 'byHand'], FrontTab: ['byHand', 'tab'],
  ConfirmSent: ['unsure', 'sent'], Refused: ['refused', 'refused', 'bad'], PostingClosed: ['refused', 'closed', 'bad'], ReviewSubmit: ['filled', 'filled', 'good'],
  Sending: ['working', 'sending', 'info'], Reopening: ['working', 'reopening', 'info'],
};
/** The steps whose button says everything; ReviewSend's status is already "Ready to send". */
export const UNMARKED = ['Continue', 'StartAgain', 'ReopenForm', 'Apply', 'CancelRun', 'ReviewSend'];
/** How many a step asks: AnswerNamed and ReadDraft count those after the one they name. */
const countOf = ([step, values]) => (['AnswerNamed', 'ReadDraft'].includes(step) ? (values.count || 0) + 1 : values.count || 1);
// A Continue whose fill stopped before it typed anything (extension/kit-ask.js): its button says the press, this says why the row is here.
const UNFILLED = ['unfilled', 'nothingFilled'];
// A code asked after the Send is in the person's mail and typed in the drawer: the label says where it is, the button what to do (owner, 24 Dec 2026: "Yes, 'Code in your email'", where it said "Robot check").
const IN_MAIL = ['email', 'codeInMail'];
// A Continue after the person's "No, it wasn't" (A325; words via coordinator 27, 24 Dec 2026): the row says why it is here again.
const SAID_NO = ['notSent', 'notSent'];
/** What the site stands behind wins over the step itself: Continue and Apply on such a job still say so. */
const SILENT = ['unfilled', 'browserSilent'];   // A331: Continue refused because the hidden browser did not answer
// In this order: the first that holds names the row; none, and the step's own mark.
const WINS = [[values => values.kitUnread, UNFILLED], [values => values.silent, SILENT], [values => values.siteCheck || values.check, MARKS.SolveCheck], [values => values.here, IN_MAIL],
  [values => values.saidNo, SAID_NO], [values => values.account, MARKS.SignIn]];
const markFor = ([step, values]) => WINS.find(([holds]) => holds(values))?.[1] || MARKS[step];

/** `step`: [name, values] of next-step.js. -> {icon, text, tone, tip}, `tip` the whole sentence; null when the step's button says everything. */
export function markOf(step) {
  const known = markFor(step);
  if (!known) return null;
  const [means, words, tone = 'warn'] = known;
  if (step[0] === 'Reopening' && step[1].fresh) return {icon: MEANS[means], text: t('pagesCommon.starting'), tone, tip: ''};   // nothing was kept: no saved form is reopened
  // A302 (owner, 24 Dec 2026, via coordinator 27: "Yes, with the number (Recommended)"): a full form with optional questions still empty is not "All filled": it says how many, in the same green.
  const text = step[0] === 'ReviewSubmit' && step[1].optional ? t('pagesStepMark.optional', {count: step[1].optional}) : t(`pagesStepMark.${words}`, {count: countOf(step)});
  return {icon: MEANS[means], text, tone, tip: lineOf(step)};
}
/** The tooltip of a step's button: what the press does, for a step with no mark; '' for one whose mark says it. */
export const buttonTip = step => (markFor(step) ? '' : lineOf(step));
