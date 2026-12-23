// Session page: the form's progress (the list's thin bar and its pill), the "Filled answers" fold, the missing-letter row, and the CV actions the ⋯ menu offers
// (owner, 9 Dec 2026: one list, the rest folded; Tailor my CV, Check match and Add job to my list moved from a row into ⋯). Moved out of session-needs.js, which calls
// showFormCard from showFormState. Guarded by test/unit/main/form-tab-closed.test.js, test/unit/renderer/letter-applying.test.js and need-proposal.test.js.
import {letterDropped, noteLetter} from '../letter-open.js';
import {shownQuestion} from '../full-question.js';
import '../../i18n/screens-pages.js';
import {addWords} from './add-result.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {accountCardOf, isSubmitted} from '../session-state.js';
import {formCounts, listWords} from '../session-summary.js';
import {jobAddress, sameJob} from '../same-job.js';
import {shared} from './shared.js';
import {$, show} from './core.js';
import {storeName} from '../store-words.js';
import {openMatchCheck} from './match-check.js';
import {reasonFor} from '../reason-words.js';
import {readyDrafts} from '../asked-items.js';
import {valueCell} from '../form-fill-value.js';
import {recordOf, valueFinder} from './session-form-values.js';
import {formGone} from './session-needs.js';  // cycle by design: used inside functions only

// The letter row and the ⋯ menu's CV actions read which CV and letter go in (lib cvOf): the general CV or one tailored to this job, with a way to tailor it.
// A knockout question is marked on its own row of the list (need-knockout.js), not in a row of its own here (owner, 9 Dec 2026: "the visa question appears twice").
let beforeRead = 0; // only the latest card draw may use an asynchronous letter/CV answer
const letterReads = new Map();   // A135: session id → its latest letter check; only that one may set its count (Claude's note on #5188)
const nextRead = item => { const n = (letterReads.get(item.id) || 0) + 1; letterReads.set(item.id, n); return n; };
const cvSeen = new Map();   // job url → {at, info}
async function cvInfo(url, given, failed) {
  const key = `${url}:${!!given}:${!!failed}`, known = cvSeen.get(key);
  if (known && Date.now() - known.at < 4000) return known.info;
  const info = await window.pilot.cvOf(url, !!given, !!failed).catch(() => null);
  cvSeen.set(key, {at: Date.now(), info});
  return info;
}
const jobOf = item => shared.allJobs.find(candidate => sameJob(candidate.url, item.url));
const lastDraw = new Map();   // session id → the arguments of its last letter check, so a tailoring from ⋯ redraws the row with them
// The words of the CV line in Details: tailored, being tailored, the general CV, or not in your list yet ('' before the app answered).
export function cvLine(item) {
  const info = [...cvSeen.entries()].filter(([key]) => key.startsWith(`${item.url}:`)).map(([, value]) => value.info).find(Boolean);
  if (!info) return '';
  return info.tailored ? t('pagesSessionStates.tailoredReady') : info.working ? t('pagesSessionStates.tailoringJob') : jobOf(item)?.code ? t('pagesSessionStates.generalCv') : t('pagesSessionStates.jobNotListed');
}
/** Tailor this job's CV (the old row's button, now in ⋯): the app restarts the open form with it when done (lib/tailored-restart.js). */
export async function tailorFor(item) {
  const job = jobOf(item);
  if (!job?.code) return {ok: false};
  const result = await window.pilot.tailorCv(job.code, `${job.title} · ${job.company}`, [job.url, item.url]);
  for (const given of [false, true]) for (const failed of [false, true]) cvSeen.delete(`${item.url}:${given}:${failed}`);
  if (result.ok && lastDraw.has(item.id)) showBefore(item, ...lastDraw.get(item.id));
  return result;
}
/** Add the job to the list (the panel's old "Add this job"): once listed, ⋯ offers Tailor my CV and Check match. */
export async function addJobFor(item) {
  const added = await window.pilot.importJob(jobAddress(item.url)).catch(error => ({ok: false, text: error.message}));
  if (added?.ok) { try { const fresh = (await window.pilot.jobs()).jobs; if (Array.isArray(fresh)) shared.allJobs = fresh; } catch {} }
  return added || {ok: false};
}
/** -> the ⋯ menu's CV entries for a session's job: Add job to my list until it is listed, then Check match and (unless tailored or tailoring) Tailor my CV.
 * problem(title, text): says a refusal (the caller's toast; this module stays below startup.js). */
export function cvMenu(item, {done = () => {}, problem = () => {}} = {}) {
  if (!item?.url || isSubmitted(item)) return [];
  const job = jobOf(item);
  // A refusal says so (the old row turned into Retry with the reason): the menu closes, so a toast carries it.
  const failed = (title, result) => { if (!result?.ok) problem(title, result?.text || result?.error || t('pagesCommon.tryAgain')); };
  if (!job?.code) return [{icon: 'plus', label: t('pagesSessionSimple.addJobList'), run: async () => { const added = await addJobFor(item); if (!added.ok) problem(t('pagesCommon.notAdded'), addWords(added)); done(); }}];
  const info = [...cvSeen.entries()].filter(([key]) => key.startsWith(`${item.url}:`)).map(([, value]) => value.info).find(Boolean);
  return [{icon: 'scale', label: t('pagesSessionSimple.checkMatch'), run: () => openMatchCheck(job)},
    ...(info?.tailored || info?.working ? [] : [{icon: 'scissors', label: t('pagesSessionStates.tailorMyCv'), run: async () => { failed(t('pagesJobs.tailorFailed'), await tailorFor(item).catch(error => ({ok: false, error: error.message}))); done(); }}])];
}
// The missing approved letter: a row above the list (it decides an application more than any field), its pill beside the bar.
function showBefore(item, account = false, letterGiven = false, letterAsked = false, letterFailed = false) {
  const read = ++beforeRead, mine = nextRead(item);
  lastDraw.set(item.id, [account, letterGiven, letterAsked, letterFailed]);
  show($('ss-before-letter'), false);
  show($('ss-before'), false);
  // A sign-in or sign-up page is not the application: no CV goes there (owner, 8 Oct 2026).
  if (isSubmitted(item) || !item.url || account) { noteLetter(item, false); return; }
  cvInfo(item.url, letterGiven, letterFailed).then(info => {
    const letter = info?.coverLetterStatus;
    const letterMissing = !!(letterAsked && letter && !letter.ready);
    if (letterReads.get(item.id) === mine) noteLetter(item, letterMissing);   // A135: its own latest check sets the count; nothing known, nothing counted
    if (read !== beforeRead || !info) return;
    const listed = letterDropped(item.background, {letterAsked, letterFailed, letterGiven});   // the drawer's own list has it, with its one button
    show($('ss-before-letter'), letterMissing && !listed);
    show($('ss-before'), letterMissing && !listed);
    if (!letterMissing || listed) return;
    $('ss-before-letter-title').textContent = t('pagesSessionStates.priorityLetter');
    $('ss-before-letter-sub').textContent = letter.reason;
    $('ss-before-letter-btn').textContent = letter.action;
    $('ss-before-letter-btn').onclick = () => import('./settings.js').then(page => page.openSetting('letter'));
    $('ss-form-pill').replaceChildren(pill(t('pagesSessionStates.letterSetup'), 'warn'));
    $('ss-needs-card').classList.remove('is-ready');
  });
}
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
// The list's thin bar and its count (listWords: the one source of 7/9), green when the form is ready.
function showBar(item, state, {gone, counts, account}) {
  const bar = !gone && state?.total ? listWords({open: 0, counts: account ? {total: account.total, done: account.done} : counts}).bar : null;
  show($('ss-needs-bar'), !!bar);
  const words = bar ? (account ? bar.text : bar.title) : '';
  show($('ss-needs-count'), !!words);
  $('ss-needs-count').textContent = words;
  $('ss-needs-count').title = words;
  $('ss-needs-bar').title = words;   // when the list is folded, the bar can still explain its count
  if (bar) $('ss-form-bar').style.width = bar.width;
  $('ss-needs-card').classList.toggle('is-ready', !!state?.ready && !gone);
}
// The list's pill: the account step, Submitted, Ready to submit, or the AI's veto (a consent link, a picklist the count cannot see); none otherwise.
function formPill(item, state, {gone, account}) {
  if (gone || !state?.total) return [];
  if (account) return [pill(account.pill.text, account.pill.tone, {dot: true, title: t('pagesSessionStates.accountStep')})];
  if (isSubmitted(item)) return [pill(t('pagesSession.submitted'), 'good', {dot: true})];
  if (state.ready) return [pill(t('pagesSessionStates.readySubmit'), 'good', {dot: true})];
  if (!state.needs || state.left) return [];
  const value1 = state.needs === '1' ? t('pagesSessionStates.seeForm') : state.needs;
  return [pill(t('pagesDynamicSessionReports.m337', {value1}), 'warn', {title: t('pagesSessionStates.onlyYou')})];
}
const fieldRow = (kind, time, mark, label, by = '') => {
  const li = el('li', kind);
  const text = el('span', 'ss-form-label', label);
  text.title = label;
  li.append(el('span', 'ss-form-time', time), el('b', 'ss-form-mark', mark), text);
  if (by) li.append(el('span', 'ss-form-by', by));
  return li;
};
// The "Filled answers" fold: who filled each answer (you, after the fill was over, or the fill), what went in (from the fill's record, the same as Reports → Form fills),
// the time only when the app saw it, sorted as filled. The account step has no list above (its empty fields are the account's): what is left for you there is listed here, first, and the fold opens.
function fillFold(card, item, state, {counts, account}) {
  const filled = [...(account ? state.filled || [] : counts.filled)].sort((a, b) => a.at - b.at);
  const left = account ? account.left : [];
  const start = filled.find(field => field.at)?.at || 0;
  $('ss-form-title').textContent = account ? account.title : item.background ? t('pagesSessionSimple.filledList') : t('pagesSessionSimple.filledAnswers', {count: filled.length});
  $('ss-form-summary').textContent = account ? `${account.done} ${account.count}` : t('pagesSessionSimple.filledSub');
  card.classList.toggle('is-open', !!account || card.classList.contains('is-open') && card.dataset.session === item.id);
  card.dataset.session = item.id;
  card.hidden = !filled.length && !left.length;
  const leftRow = (label, index) => {
    const li = fieldRow('is-left', '', '○', shownQuestion(state.full, label), index === 0 && state.needs ? t('pagesAuditThird.a179') : '');
    li.title = reasonFor(state, label) || '';   // why the fill left it (reason-words.js)
    return li;
  };
  // The record is read only for an open list; the account step's fields are not the application's.
  const record = !account && item.url && card.classList.contains('is-open') ? recordOf(item, `${filled.length}:${isSubmitted(item)}`, () => showOpenCard(item)) : [];
  const valueFor = valueFinder(record || []);
  const filledRow = field => {
    const li = fieldRow(field.by === 'you' ? 'is-filled is-yours' : 'is-filled', field.at ? clock(Math.max(0, field.at - start)) : '', '✓', shownQuestion(state.full, field.label), field.by === 'you' ? 'you' : '');
    if (!account) withValue(li, record ? valueCell(valueFor(field.label)) : el('span', 'muted', t('pagesFormFills.reading', {storeName: storeName()})));
    return li;
  };
  $('ss-form-fields').replaceChildren(...left.map(leftRow), ...filled.map(filledRow));
}
const withValue = (li, value) => { li.classList.add('has-value'); value.title = value.textContent; li.insertBefore(value, li.children[3] || null); };
// A read that ends, or a fold just opened, draws the card again, only while this application is still the one on screen.
let shownCard = null;   // {item, state}
function showOpenCard(item) { if (shownCard?.item.id === item.id) showFormCard(shownCard.item, shownCard.state); }
document?.getElementById('ss-form-head')?.addEventListener('click', () => queueMicrotask(() => shownCard && showOpenCard(shownCard.item)));
// A drafted answer is in the form: on a form that is ready it counts as filled, so "3 of 4" never stands beside "every required field is filled".
const countsOf = (item, state) => { const counts = formCounts(state), left = Math.max(0, counts.left - readyDrafts(item.background, state).length); return {...counts, left, done: counts.total - left}; };
/** The form's progress on the page: the list's thin bar and its pill, and the "Filled answers" fold (formCounts: the one source of 7/9 and of the fold's count). */
export function showFormCard(item, state) {
  const card = $('ss-form-card'), gone = formGone(item);
  shownCard = {item, state};
  const parts = {gone, counts: countsOf(item, state), account: accountCardOf(item, state)};
  showBar(item, state, parts);
  $('ss-form-pill').replaceChildren(...formPill(item, state, parts));
  card.hidden = !state?.total || gone;
  if (card.hidden) { show($('ss-before'), false); nextRead(item); noteLetter(item, false); return; }   // A135: no form card, no letter counted
  showBefore(item, !!state.account, state.letterGiven === true, state.letterAsked === true, state.letterFailed === true);
  fillFold(card, item, state, parts);
}
// The session page's header reads these through shared (session-log.js would close an import cycle).
shared.cvLine = cvLine;
