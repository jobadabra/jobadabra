// Application questions, one at a time (owner's mockup, 17 Oct 2026: "THIS IS TOO CROWDED/OVERWHELMING... Move the questionnaire out of the Jobs
// page"): a right drawer over the main column, in the job drawer's frame (job-drawer.css) and its overlay slot (renderer/overlay-slot.js), so it
// never stacks over Recent activity or a job. A fixed header (title, "Question 2 of 9", the navigator: renderer/question-nav.js), one question with the
// control of its kind (renderer/question-control.js), a suggested answer told apart from a missing one, its source on demand, and a fixed footer:
// Back · Skip · Save. Drafts are kept when it closes. Two drawers, one frame (Why (28 Oct 2026, owner, superseding 18 Oct "One queue for all"): "Fill your
// details" walks the Your details items, "What we learned" the reusable questions with Later · Confirm / Save change); each is one list of
// pages/jobs-questions.js questionsNow, so its count is the card's and the tab's. Set-aside questions are listed apart in What we learned's navigator.
// Opened from Jobs' cards, the Profile tabs and ⌘K (nav.js). Guarded by test/unit/renderer/question-drawers.test.js, test/unit/renderer/question-review.test.js, test/unit/renderer/question-kinds-screens.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {answerControl} from '../question-control.js';
import {markFor} from '../question-kind.js';
import {needsCheck} from '../question-values.js';
import {marketAsk, salaryForJob, settledMarket} from '../salary-market.js';
import {KEEP_AS_IS} from '../question-filter.js';
import {claimOverlay, escapesPanel, registerOverlay, releaseOverlay} from '../overlay-slot.js';
import {button, skeleton, stateCard} from '../job-drawer/parts.js';
import {loadQuestions, questionsNow, registerDrawer} from './jobs-questions.js';
import {$} from './core.js';
import {fromDetailsLine} from '../answered-from-details.js';
import {alsoKeys} from '../question-wordings.js';
import {askWords, placeWords, questionNav, shortTitle, sourceOf} from '../question-nav.js';
import {plainError} from '../run-warnings.js';
import {consentHelp} from './consent-setting.js';

export {shortTitle};

const DRAFTS = 'questionDrafts';
// Each drawer's words (owner's sketch, 28 Oct 2026).
export const DRAWERS = {
  details: {title: t('pagesProfileMore.fillDetails'), lead: t('pagesAuditThird.a146'), skip: t('pagesCommon.skip'), save: t('pagesCommon.save'),
    done: t('pagesExtraLabels.detailsComplete'), doneText: t('pagesAuditThird.a147')},
  learned: {title: t('pagesCommon.learned'), lead: t('pagesAuditThird.a148'), skip: t('pagesStatus.later'), save: t('pagesCommon.save'), confirm: t('pagesStatus.confirm'), change: t('pagesExtraLabels.saveChange'),
    done: t('pagesExtraLabels.nothingCheck'), doneText: t('pagesAuditThird.a149')},
};
let settingsRequest = null;
const state = {open: false, settings: null, scope: null, readFailed: false, counting: false, saves: 0, onClose: null, kind: 'details', queue: [], setAside: [], consent: 0, fromDetails: 0, at: 0, aside: null, saved: '', error: '', busy: false, loading: false, failed: ''};
const drafts = new Map();
try { for (const [key, value] of Object.entries(JSON.parse(localStorage.getItem(DRAFTS) || '{}'))) drafts.set(key, String(value)); } catch {}
const draftKeyOf = q => q.answerKey || (q.format?.requireSalaryUnits && state.scope?.job ? `salary:${shortHash(`${state.scope.job.url}|${q.key}`)}` : q.key);
const keepDrafts = () => { try { localStorage.setItem(DRAFTS, JSON.stringify(Object.fromEntries(drafts))); } catch {} };

const current = () => state.aside || state.queue[state.at] || null;

function header() {
  const head = el('header', 'jd-head qr-head');
  const top = el('div', 'jd-top');
  const close = Object.assign(el('button', 'ghost icon-btn jd-control'), {type: 'button', title: t('pagesCommon.close'), ariaLabel: t('pagesCommon.close')});
  close.append(icon('close'));
  close.addEventListener('click', closeQuestionReview);
  const title = el('div', 'jd-title');
  const words = DRAWERS[state.kind];
  // Why (15 Nov 2026, owner: "Not sure if the panel title should be \"What we learned\"… we didn't learn yet. we're learning" · chose "Fill out the gaps"): a job's queue (state.scope) is named for what the person does; the global drawer's rename is a follow-up.
  const named = state.scope ? {title: t('pagesReadinessTab.jobQueueTitle'), lead: t('pagesReadinessTab.jobQueueLead')} : words;
  title.append(el('h2', '', named.title), el('p', 'muted', named.lead));
  // Why (28 Oct 2026, owner: "Saved answers… It's getting dropped"): the header's way out is "What we learned", the whole Profile tab (was Saved answers, 19 Oct).
  const saved = Object.assign(el('button', 'secondary with-icon qr-saved-btn'), {type: 'button', id: 'review-learned-tab'});
  saved.append(icon('bookmark'), el('span', '', t('helperFlow.yourDetails')));
  saved.addEventListener('click', () => manageAnswers('', 'all'));
  top.append(el('span', 'qr-head-icon', icon(state.kind === 'details' ? 'user' : 'sparkle')), title, ...(state.kind === 'learned' ? [saved] : []), close);
  head.append(top);
  if (state.kind === 'details' && state.fromDetails > 0) head.append(el('p', 'muted small qr-details', fromDetailsLine(state.fromDetails)));
  if (!state.queue.length && !state.aside) return head;
  head.append(questionNav(state, drafts, go));
  return head;
}

// The navigator's moves: a question of the queue ('q') or a set-aside one ('s') by index, or a step (-1 / +1) like Back and Skip.
function go(kind, index) {
  if (kind === 'step') { step(index); return; }
  state.aside = kind === 's' ? state.setAside[index] : null;
  if (kind === 'q') state.at = index;
  state.saved = state.error = '';
  draw();
}

// Why (3 Nov 2026, owner: the line sat under every question, "Workload" included): the cases line is for a learning a form taught, whose answer has conditions,
// not for a Your details fact or a Profile question.
const casesLine = (written, mine) => (written && (!mine || mine.kind === 'taught')
  ? [el('p', 'muted small qr-cases', t('pagesProfileMore.specificAnswers'))] : []);

// Why (2 Nov 2026, owner: "we don't have an option to dismiss a question"): ONE action, one wording, on every question that is not a pick between two copies. It only hides the
// question (lib/question-dismissed.js: both drawers, their counts and Focus); nothing in the store changes, and a dismissed question has "Bring back". -> [button] or [].
function dismissAction(q, mine) {
  const make = (id, words, glyph, title, on) => {
    const button = Object.assign(el('button', 'secondary with-icon qr-dismiss'), {type: 'button', id, title});
    button.append(icon(glyph), el('span', '', words));
    button.addEventListener('click', () => dismiss(q, on));
    return button;
  };
  if (q.dismissed) return [make('qr-bring-back', t('pagesExtraLabels.bringQuestion'), 'undo', t('pagesProfileMore.askedAgain'), false)];
  const pick = mine && ['which', 'conflict', 'where'].includes(mine.kind);
  return pick || state.aside ? [] : [make('qr-dismiss', t('pagesExtraLabels.dismissQuestion'), 'close', t('pagesAuditThird.a150'), true)];
}

function question(q) {
  const body = el('div', 'jd-body qr-body');
  const mine = q.details;   // a Your details item: no form asked it, it is a fact about you
  const asked = el('p', 'muted small qr-asked', sourceOf(q, state.aside ? null : state.scope?.job));
  if (mine) asked.append(' ', pill(sourceWords(mine), 'warn'));
  if (state.aside) asked.append(' ', pill(t('pagesProfileMore.setAside'), 'neutral'));
  body.append(asked, el('h3', 'qr-question', q.question));
  if (mine?.line) body.append(el('p', 'qr-line', mine.line));
  const draftKey = draftKeyOf(q);
  const suggested = Boolean(q.proposal);
  const box = el('div', `qr-answer ${suggested ? 'is-suggested' : 'is-missing'}`);
  const kind = el('p', 'qr-answer-kind');
  kind.append(icon(suggested ? 'sparkle' : 'alert'), el('span', '', kindWords(suggested, mine)));
  box.append(kind);
  const label = el('label', 'qr-label', answerLabel(mine));
  // Why (28 Oct 2026, owner: "a textarea… please describe… different scenarios… Be as specific as possible"): a learning's free-text answer holds its
  // conditions ("Contract only if remote"), so What we learned writes it in a few lines with the cases asked for; choices keep their pickers.
  const written = state.kind === 'learned' && (q.format?.control || 'text') === 'text';
  const control = answerControl(written ? {...q.format, control: 'textarea'} : q.format, drafts.get(draftKey) ?? q.proposal ?? q.value ?? '', value => {
    if (String(value) === String(q.proposal || '')) drafts.delete(draftKey); else drafts.set(draftKey, String(value));
    keepDrafts();
    word.textContent = saveWord(q, value);
    confirm.disabled = state.busy || !ready();
  }, {placeholder: t('pagesProfileMore.typeAnswer'), ariaLabel: q.question, chips: Boolean(mine)});
  control.id = 'qr-control';
  // A value to make exact is ready only once its parts read (the same rule as the line's Check chip); an unclear answer once it changed ("Keep as is" keeps it).
  const ready = () => control.complete && !(mine?.kind === 'check' && needsCheck(q.format?.kind, control.value))
    && !(mine?.kind === 'unclear' && String(control.value).trim() === String(q.value ?? '').trim());
  box.append(label, ...casesLine(written, mine), control);
  body.append(box);
  if (mine?.kind === 'which') body.append(el('p', 'muted small', t('pagesDynamicProfileReady.m305', {"hint": q.hint})));
  if (q.coveredBy) {
    const source = el('details', 'plain qr-source');
    const view = Object.assign(el('button', 'link small', t('pagesProfileMore.viewSource')), {type: 'button', id: 'qr-source-go'});
    view.addEventListener('click', () => manageAnswers(q.coveredBy));
    source.append(el('summary', '', t('pagesProfileMore.source')), el('p', 'muted small', t('pagesDynamicProfileReady.m306', {"coveredBy": q.coveredBy})), view);
    body.append(source);
  }
  if (q.hint && mine?.kind !== 'which') body.append(el('p', 'muted small', q.hint));
  body.append(...dismissAction(q, mine));
  if (mine?.kind === 'unclear') {   // the AI found it unclear; the person may know better: never asked again for this value
    const keepIt = Object.assign(el('button', 'link small qr-drop', t('pagesProfileMore.keepAsIs')), {type: 'button', id: 'qr-keep', title: t('pagesProfileMore.rightAsIs')});
    keepIt.addEventListener('click', () => answer(q, KEEP_AS_IS));
    body.append(keepIt);
  }
  if (state.saved) body.append(el('p', 'muted small qr-saved', state.saved));
  if (state.error) body.append(el('p', 'message error', plainError(state.error)));
  if (state.consent) body.append(el('p', 'muted small qr-consent', consentHelp(state.settings)));
  const word = el('span', '', saveWord(q, drafts.get(draftKey) ?? q.proposal ?? q.value ?? ''));
  const confirm = Object.assign(el('button', 'primary'), {type: 'button', id: 'qr-confirm'});
  confirm.append(word, icon('chevron'));
  confirm.disabled = state.busy || !ready();
  confirm.addEventListener('click', () => ready() && answer(q, String(control.value).trim()));
  if (control.tagName === 'INPUT') control.addEventListener('keydown', event => { if (event.key === 'Enter' && control.value.trim()) answer(q, control.value.trim()); });
  return {body, confirm};
}

// The primary button's word: What we learned's suggested answer as it is → Confirm, changed → Save change; anything else → Save.
const saveWord = (q, value) => {
  const words = DRAWERS[state.kind];
  return state.kind === 'learned' && q.proposal ? (String(value) === String(q.proposal) ? words.confirm : words.change) : words.save;
};

function footer(confirm) {
  const bar = el('footer', 'jd-foot qr-foot');
  const back = button(t('pagesProfileMore.back'), () => step(-1), 'ghost');
  back.id = 'qr-back';
  back.disabled = !state.aside && state.at === 0;
  const skip = button(DRAWERS[state.kind].skip, () => step(1), 'secondary');
  skip.id = 'qr-skip';
  skip.disabled = !state.aside && state.queue.length < 2;
  bar.append(back, el('span', 'qr-gap'), skip, confirm);
  return bar;
}

function step(by) {
  if (state.aside) state.aside = null;
  else if (state.queue.length) state.at = (state.at + by + state.queue.length) % state.queue.length;
  state.saved = state.error = '';
  draw();
}

// Dismiss (on) or bring back (off) one question: the one state of lib/question-dismissed.js; the lists are read again, so the counts follow.
async function dismiss(q, on) {
  state.busy = true;
  state.error = '';
  draw();
  const result = await window.pilot.dismissQuestion(q.key, q.question, on).catch(error => ({ok: false, error: error.message}));
  state.busy = false;
  if (!result?.ok) { state.error = result?.error || t('pagesAuditThird.a151'); draw(); return; }
  state.saved = on ? t('pagesAuditThird.a152') : t('pagesAuditThird.a153');
  if (on) { state.queue = state.queue.filter(each => each !== q); state.at = Math.min(state.at, Math.max(state.queue.length - 1, 0)); }
  else { state.setAside = state.setAside.filter(each => each !== q); state.aside = null; }
  draw();
  await loadQuestions({force: true});
  if (state.open) syncQueue();
}

// Confirm: the answer goes to its home (lib/answer-home.js); the question leaves the queue; the next one shows. Why (28 Oct 2026, owner:
// "I don't get the use of this checkbox… We learn general things about the user… conclusions that help on any job/form"): no "Reuse for matching
// questions" switch; what reaches a drawer is reusable by the AI's verdict (lib/question-reuse.js), one job's questions never do.
async function answer(q, value) {
  state.busy = true;
  state.error = '';
  state.readFailed = false;   // each answer reads again: an earlier failed read does not skip this one (#4426 Gitar)
  draw();
  const began = Date.now();
  const result = await window.pilot.answerQuestion(q.answerKey || q.key, value, markFor(q.format), ...(!q.answerKey && q.also?.length ? [{also: alsoKeys(q)}] : [])).catch(error => ({ok: false, error: error.message}));
  state.busy = false;
  // Each Save's outcome in app.log (18 Dec 2026: a Save that seemed to do nothing left no line): the drawer, a job's queue or not, how long; the question only as a short hash, never its words or the answer.
  window.pilot?.uiLog?.('questions: an answer was saved', JSON.stringify({ok: !!result?.ok, drawer: state.kind, job: !!state.scope, key: shortHash(q.key), ms: Date.now() - began}));
  if (!result?.ok) { state.error = result?.error || t('pagesAuditThird.a151'); draw(); return; }
  state.saves += 1;
  drafts.delete(draftKeyOf(q));
  keepDrafts();
  document.dispatchEvent(new Event('question-answered'));   // the answer may have gone to a Your details line: that page reads its lines again (details-facts.js)
  state.saved = value ? t('pagesDynamicProfileReady.m307', {"value1": placeWords(result.homeName || 'What we learned')}) : '✓ Done';
  if (state.aside) { state.setAside = state.setAside.filter(each => each !== q); state.aside = null; }
  else { state.queue = state.queue.filter(each => each.key !== q.key); state.at = Math.min(state.at, Math.max(state.queue.length - 1, 0)); }
  // The finish card counts the other open questions: read them without this answer. Why (15 Nov 2026, #4424/#4425 Gitar): a failed read is logged and named on the card,
  // which then offers only Back (it reads the job's check again), never Continue from a list that still holds the answered question.
  // The store unreachable does not reject: the read resolves with questionsNow().error set (jobs-questions.js readQuestions), so that is a failed read too (#4426 Gitar).
  // Why (18 Dec 2026, seen live on a slow store): that read took over a minute and the drawer stayed on the answered question meanwhile. The next step draws at once; the finish card offers
  // Continue only once the count is in (state.counting).
  const last = !!state.scope && !state.queue.length;
  state.counting = last;
  draw();
  const read = loadQuestions({force: true});   // Jobs' card counts again
  if (!last) { read.catch(readFailed); return; }
  state.readFailed = !(await read.then(() => !questionsNow().error || readFailed(questionsNow().error), readFailed));
  state.counting = false;
  if (state.open && state.scope && !current()) draw();
}
/** A short, stable stand-in for a question's key in a log line (never the question's words). */
const shortHash = text => { let hash = 0; for (const char of String(text || '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0; return hash.toString(36); };
function readFailed(error) {
  window.pilot?.uiLog?.('questions: the re-read after an answer failed', String(error?.message || error).slice(0, 200));
  return false;
}

// A job's scope spans both drawers (Fix all: its details, then its questions): with the open one done, the other drawer's items of this job follow; false when none is left.
// Why (15 Nov 2026, #4421 Gitar: "Fix all N" counted both drawers, the queue covered the first): the finish card shows only when the whole job is done.
function otherDrawer() {
  const other = state.kind === 'details' ? 'learned' : 'details';
  if (!(questionsNow()[other] || []).some(q => state.scope.keys.has(q.key))) return false;
  state.kind = other;
  Object.assign(state, listOf(questionsNow(), other));
  state.at = 0;
  state.saved = '';
  return true;
}

// The questions asked for are all answered (state.scope, the ONE state of a job's queue; its one owner is this file).
// Why (14 Nov 2026, #4325, owner: "When it finishes, the user should have 2 options: return back to the job apply readiness, or continue with other (general) questions in the queue" · "if he chooses the 2nd, then we bring the global pool of questions"): Back closes (the opener's onClose reads the check again); Continue drops the scope, so the normal ranked queue shows every open question.
function finishCard() {
  const actions = [button(t(state.scope.stay ? 'pagesCommon.done' : 'pagesReadinessTab.backToJob'), () => closeQuestionReview(), 'primary')];
  // Why (#4427): the other questions may all be in the other drawer (a job scoped to its details, general questions still open): Continue opens the drawer that holds some, this one first.
  const next = [state.kind, state.kind === 'details' ? 'learned' : 'details'].find(kind => (questionsNow()[kind] || []).length);
  if (!state.readFailed && !state.counting && next) {
    actions.push(button(t('pagesReadinessTab.continueOthers'), () => {
      state.scope = null;
      state.kind = next;
      Object.assign(state, listOf(questionsNow(), next));
      state.at = 0;
      state.saved = state.error = '';
      draw();
    }, 'secondary'));
  }
  return el('div', 'jd-body qr-body', stateCard({icon: 'check', tone: 'good', title: t('pagesReadinessTab.jobDone'), text: t(state.readFailed ? 'pagesReadinessTab.jobDoneUnread' : 'pagesReadinessTab.jobDoneText'), actions}));
}

// The AI's market for a job's place (lib/salary-markets.js), asked once per place and labels while the app runs; its answer draws the drawer again.
const markets = new Map();
function marketOf(q, job, facts) {
  const ask = marketAsk(q, job, facts), key = ask && JSON.stringify(ask);
  if (!ask) return '';
  if (!markets.has(key)) {
    markets.set(key, '');
    // A failed read leaves the market unknown: the control asks for the currency (never the Profile's), as before the answer.
    // An answer typed meanwhile (its draft under the job's own salary key) stays: the market is then not applied (settledMarket).
    window.pilot.salaryMarketFor?.(ask.place, ask.labels).then(label => {
      const use = settledMarket(label, drafts.has(draftKeyOf(salaryForJob(q, job, facts))));
      if (use) { markets.set(key, use); draw(); }
    }, () => markets.delete(key));
  }
  return markets.get(key);
}

export function draw() {
  const panel = $('review-panel');
  if (!panel || !state.open) return;
  if (state.loading) { const body = el('div', 'jd-body qr-body'); body.append(...skeleton()); panel.replaceChildren(header(), body); return; }
  if (state.failed) {
    panel.replaceChildren(header(), el('div', 'jd-body qr-body', stateCard({icon: 'alert', tone: 'bad', title: t('pagesProfileMore.questionsFailed'), text: state.failed,
      actions: [button(t('pagesCommon.retry'), () => openQuestionReview({force: true, queue: state.kind, jobKeys: state.scope ? [...state.scope.keys] : null, job: state.scope?.job, stay: state.scope?.stay, onClose: state.onClose}))]})));   // the drawer that was open (Gitar on #2325)
    return;
  }
  const q = current();
  if (!q && state.scope && otherDrawer()) { draw(); return; }
  if (!q && state.scope) { panel.replaceChildren(header(), finishCard()); return; }
  if (!q) {
    const done = stateCard({icon: 'check', tone: 'good', title: DRAWERS[state.kind].done, text: DRAWERS[state.kind].doneText});
    const body = el('div', 'jd-body qr-body', done);
    // Why (3 Nov 2026, code review): with the last question dismissed there is no navigator, so its Dismissed group is listed here, each with Bring back.
    for (const gone of state.setAside.filter(each => each.dismissed)) {
      const back = Object.assign(el('button', 'secondary with-icon qr-dismiss'), {type: 'button', title: t('pagesProfileMore.askedAgain')});
      back.append(icon('undo'), el('span', '', t('pagesProfileMore.bringBack')));
      back.addEventListener('click', () => dismiss(gone, false));
      body.append(el('p', 'muted small qr-dismissed-row', t('pagesFinalCopy.dismissed', {question: shortTitle(gone.question, 80)})), back);
    }
    if (state.saved) body.append(el('p', 'muted small qr-saved', state.saved));
    const foot = el('footer', 'jd-foot qr-foot', button(t('pagesCommon.close'), closeQuestionReview, 'secondary'));
    panel.replaceChildren(header(), body, foot);
    return;
  }
  const job = state.aside ? null : state.scope?.job;
  const facts = questionsNow().salaryFacts, {body, confirm} = question(salaryForJob(q, job, facts, marketOf(q, job, facts)));
  panel.replaceChildren(header(), body, footer(confirm));
}

// The drawer's list and its set-aside ones (What we learned only); start: a key that names the drawer it is in.
const listOf = (now, kind) => ({queue: (now[kind] || []).filter(q => !state.scope || state.scope.keys.has(q.key)), setAside: [...new Map([...(kind === 'learned' ? now.hidden : []), ...(now.dismissed?.[kind] || [])].map(q => [q.key, q])).values()]});
const drawerOf = (now, key, kind) => (key && (now.learned || []).some(q => q.key === key) ? 'learned' : key && (now.details || []).some(q => q.key === key) ? 'details' : kind);

// Opens a drawer (queue: 'details' | 'learned') on its questions (read once if Jobs has not read them yet). start: a question's key to show first.
// job: the active posting, when this drawer was opened by Apply readiness.
// jobKeys: the keys of the questions the opener asked for (one row's, or a job's missing items): the drawer shows only them, and a finish card (Back / Continue with the other questions) follows the last; onClose({away}): called once when it closes (away: another screen took over, so the opener does not bring its own drawer back).
// Why (14 Nov 2026, #4325, owner: "make it easy for him to fix all the issues"; `stay`, 21 Dec 2026): the job drawer opens with the posting that asked the questions, and reads its stored check again when it closes; from Needs you nothing opens after it.
export async function openQuestionReview({force = false, start = '', queue = 'details', jobKeys = null, job = null, stay = false, onClose = null} = {}) {
  claimOverlay('review');
  state.open = true;
  state.settings = null;
  const requested = settingsRequest = Symbol();
  Promise.resolve().then(() => window.pilot.state?.()).then(result => {
    if (!state.open || settingsRequest !== requested) return;
    state.settings = result?.settings || null;
    const note = $('review-panel')?.querySelector('.qr-consent');
    if (note) note.textContent = consentHelp(state.settings);
  }).catch(() => {});   // The form's manual instruction is safe while the preference is unknown.
  state.onClose = onClose;
  state.scope = jobKeys?.length ? {keys: new Set(jobKeys), job, stay} : null;   // stay: opened from Needs you, where closing leaves the person (A61, 21 Dec 2026)
  state.readFailed = false;
  state.saves = 0;
  $('review-drawer-layer').hidden = false;
  let now = questionsNow();
  // The questions saved last time (Jobs' card shows them from this computer) open the drawer at once; the store's answer replaces them when it arrives.
  // Nothing saved: a loading card until the store answers.
  const background = !force && !now.read && now.details.length + now.learned.length > 0;
  if (!background && (force || !now.read)) {
    state.loading = true;
    state.failed = '';
    draw();
    await loadQuestions({force});   // not forced: a read Jobs already started is joined
    now = questionsNow();
    state.loading = false;
  }
  state.failed = now.error || '';
  state.kind = drawerOf(now, start, DRAWERS[queue] ? queue : 'details');
  Object.assign(state, listOf(now, state.kind));
  state.fromDetails = now.fromDetails || 0;
  state.consent = now.consent || 0;
  state.aside = null;
  state.saved = state.error = '';
  const at = state.queue.findIndex(q => q.key === start);
  state.at = at < 0 ? 0 : at;
  draw();
  $('qr-control')?.focus?.();
  if (background) {
    await loadQuestions();
    if (state.open) syncQueue();
  }
}

// The store answered after the drawer opened on the saved list: take its list, staying on the question being read when it is still open.
function syncQueue() {
  const now = questionsNow(), keep = current()?.key;
  state.failed = '';
  Object.assign(state, listOf(now, state.kind));
  state.fromDetails = now.fromDetails || 0;
  state.consent = now.consent || 0;
  if (state.aside) state.aside = state.setAside.find(q => q.key === keep) || null;
  if (!state.aside) { const at = state.queue.findIndex(q => q.key === keep); state.at = at < 0 ? Math.min(state.at, Math.max(state.queue.length - 1, 0)) : at; }
  draw();
}

/**
 * A job's queue opened from the list already read gets its keys again once the store's fresh list is in (pages/jobs-readiness-queue.js): the same drawer, on the question being read.
 * -> 'kept' (rescoped, or left as it is: closed by the person, or a Save since, whose list may predate it), or 'empty': the fresh list holds none of the job's items and nothing was
 * saved, so the drawer closes without its onClose and the caller says what is still missing (#4865 review: never left on a question no longer queued).
 */
export function rescopeQuestions(jobKeys) {
  if (!state.open || !state.scope || state.saves) return 'kept';
  if (!jobKeys?.length) { state.onClose = null; closeQuestionReview(); return 'empty'; }
  state.scope.keys = new Set(jobKeys);
  syncQueue();
  return 'kept';
}

/** Closes the drawer. `{away: true}`: another screen took over (the overlay slot, Profile), so the opener's onClose does not bring its own drawer back. A click or Esc passes no `away`. */
export function closeQuestionReview(options) {
  if (!state.open) return;
  state.open = false;
  releaseOverlay('review');
  $('review-drawer-layer').hidden = true;
  const done = state.onClose;
  // Why (15 Nov 2026, #4421 Gitar): another overlay that takes the slot may give it back (its Back); restore the active job with its scoped keys, and where its closing leads (stay, 21 Dec 2026), when that overlay gives the queue back.
  parked = options?.away === true && state.scope ? {jobKeys: [...state.scope.keys], job: state.scope.job, stay: state.scope.stay, onClose: done} : null;
  state.onClose = null;
  state.scope = null;
  done?.({away: options?.away === true});
}
let parked = null;   // a job's queue another overlay displaced: its scope and onClose, restored when the slot gives the drawer back

// Profile → What we learned on its Confirmed view (a question's "covered by"; the drawer header's button opens All), searched for a saved answer's name when one is given.
export async function manageAnswers(query = '', view = 'confirmed') {
  closeQuestionReview({away: true});
  const [{openView}, {settingsPage}, {profileTab}, answers] = await Promise.all([import('./nav.js'), import('./settings.js'), import('./profile.js'), import('./application-answers.js')]);
  answers.searchAnswers(query, view);
  openView('settings');
  settingsPage('profile');
  profileTab('answers');
}

/** Profile → Your details. */
export async function openDetailsTab() {
  const [{openView}, {profileTab}] = await Promise.all([import('./nav.js'), import('./profile.js')]);
  openView('settings', {section: 'profile'});
  profileTab('details');
}

registerOverlay('review', {root: () => $('review-drawer-layer'), close: () => closeQuestionReview({away: true}), open: () => openQuestionReview({queue: state.kind, ...(parked || {})})});   // back to the drawer it was
$('review-drawer-backdrop')?.addEventListener('click', closeQuestionReview);
$('questions-review')?.addEventListener('click', () => openQuestionReview({queue: 'details'}));
$('learned-review')?.addEventListener('click', () => openQuestionReview({queue: 'learned'}));
$('letter-setup-go')?.addEventListener('click', () => import('./settings.js').then(({openSetting}) => openSetting('letter')));   // the cover letter is a setting, not a question
$('questions-manage')?.addEventListener('click', event => { event.preventDefault(); manageAnswers(); });
document.addEventListener('keydown', event => { if (state.open && escapesPanel(event)) closeQuestionReview(); });

/** The source pill of a Your details item: a contact detail says how many forms ask it, any other kind why it is in the queue. */
const sourceWords = mine => (mine.kind === 'contact' ? askWords(mine) : mine.source);
/** The line over the answer box: a suggested answer, or what the item asks (a contact detail by its rating, see question-nav.js askWords). */
const kindWords = (suggested, mine) => (suggested ? t('pagesExtraLabels.suggestSaved') : askWords(mine || {}, t('pagesCommon.missingAnswer')));
/** The label over the answer control: a pick between existing values, or a written answer. */
const answerLabel = mine => (['which', 'where'].includes(mine?.kind) ? t('pagesExtraLabels.yourPick') : t('pagesCommon.yourAnswer'));
registerDrawer(openQuestionReview);   // the pages it imports open it through jobs-questions.js openDrawerAt
