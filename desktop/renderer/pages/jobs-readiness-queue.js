// The drawer's Apply readiness buttons that go to the answers queue ("Add it", "Answer it", "Fix all N in the queue"): the job's missing questions are put in the queue first (the main process,
// lib/queue-job-missing.js), then the queue's own drawer (pages/question-review.js) opens at the one asked for; when it closes the job's stored check is read again and the job's drawer comes back on Apply readiness.
// Why (14 Nov 2026, #4325, owner: "make it easy for him to fix all the issues so that all jobs/forms can be fully automated" · "Either using the answers queue"). The drawer imports no page (arch-check
// no-circular), so renderer/app.js (which nothing imports) hands this to job-drawer/drawer-actions.js. Guard: integration/app/screen-apply-readiness-actions.test.js.
import {jobPlace} from '../targets.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {keyFor, queueRoute, queueScope} from '../apply-readiness-view.js';
import {nextPart} from '../job-drawer/drawer-actions.js';
import {loadQuestions, questionsNow} from './jobs-questions.js';
import {openDetailsTab, openQuestionReview, rescopeQuestions} from './question-review.js';
import {openJobPanel} from './job-panel.js';
import {setRead} from './jobs-triage.js';
import {shared} from './shared.js';
import {toastMessage} from './startup.js';
import {askAnswerHere} from './answer-here-dialog.js';
import {plainError} from '../run-warnings.js';

export {keyFor};   // its home is apply-readiness-view.js (pure, unit-tested); kept here for this page's callers

let latest = 0;   // the job whose queue was opened last: only it may bring its drawer back (Gitar on #4394: an earlier job's close must not open its drawer over a newer job's)

/** After the queue closes: the job's stored check is compared with what was just saved (no browser), and its drawer comes back on Apply readiness unless another screen took over or the press
 * came from Needs you (`stay`). Why (A61, 21 Dec 2026): closing the questions there moved the person to the Jobs page. */
async function back(job, {away, stay = false, token = latest}) {
  const read = await Promise.resolve().then(() => window.pilot.applyReadinessStored(job)).catch(() => null);
  if (latest !== token) return;
  if (read && typeof read === 'object') setRead(job.url, read);
  if (away) return;
  if (stay) return read;
  nextPart.set(job.url, 'readiness');
  openJobPanel(job, 'application');
  return read;
}

/**
 * The question the queue cannot hold, asked in a pop-up: an answer typed there is kept with the answers; no answer action starts an application.
 * Why (owner's 0.9.71 retest, 18 Dec 2026, A05): Answer opened and filled a Chrome application before saying so; the person now chooses first.
 */
async function answerOrOpen(job, left, formOnly = [], stay = false, token = latest) {
  // A question kept for its form (a one-job or consent verdict, lib/queue-job-missing.js `unavailable`) is never saved as an answer for every job and remains pending (21 Dec 2026 audit).
  if (formOnly.includes(left)) { toastMessage(t('pagesReadinessTab.notQueued', {question: left}), t('pagesApplying.formOnlyPending'), jobPlace(job), 'warn'); return; }
  const choice = await askAnswerHere(left, job);
  if (latest !== token) return;
  if (!choice?.answer) return;
  const saved = await Promise.resolve().then(() => window.pilot.rememberAnswer(left, choice.answer)).catch(error => ({ok: false, error: String(error?.message || error)}));
  if (!saved?.ok) { toastMessage(t('pagesReadyTab.answerNotSaved'), plainError(saved?.error || ''), jobPlace(job), 'bad'); return; }
  toastMessage(t('pagesReadyTab.answerSaved'), '', jobPlace(job), 'good');
  await back(job, {away: false, stay, token});
}

/**
 * None of the items is in the queue. The check was read again: what it no longer lacks needs nothing; a detail that is still missing is typed in Profile → Your details, and a question that has no place there is said.
 * Why (13 Dec 2026, seen in the staging app): "Answer it" went back to the same drawer without a word.
 */
async function elsewhere(job, queue, labels, asked, formOnly = [], stay = false, token = latest) {
  const read = await back(job, {away: false, stay, token});
  if (read === undefined || latest !== token) return;   // another job took over
  const left = [...labels, ...asked].find(label => !read || (read.match?.missing || []).some(item => item.label === label || item.asked === label));
  if (!left) return;
  if (formOnly.includes(left) || queue !== 'details') { await answerOrOpen(job, left, formOnly, stay, token); return; }
  await openDetailsTab();
  toastMessage(t('pagesReadinessTab.notQueued', {question: left}), t('pagesReadinessTab.typeInDetails'), jobPlace(job), 'warn');
}

/**
 * Opens the queue for a job's missing items: `queue` 'details' | 'learned', `labels` the to-dos' labels in that drawer (a row button: its one label; Fix all: the job's items of the first drawer), `others` Fix all's labels of the other drawer (they follow in the same scope).
 * The queue opens scoped to this job's questions (question-review.js `scope`), on the first of them (a row button: that exact one). When the job's last one is answered the finish card offers "Back to Apply readiness" (re-reads the stored check) or "Continue with the other questions" (the global queue). A label the queue does
 * not hold (set aside, "Don't keep") is left out; none held = elsewhere().
 * Design (14 Nov 2026, owner: "Simple: open the queue at this job's first item (Recommended)" · "Close and return to the job (Recommended)"): one scope, no chain; the other drawer is one more press. Refined (owner, 14 Nov 2026): "The queue should have only the questions on this particular job" · "return back to the job apply readiness. or continue with other (general) questions".
 */
export async function openReadinessQueue(job, {queue, labels, asked = labels, others = [], otherAsked = others}, {stay = false} = {}) {
  const token = ++latest;
  const began = Date.now(), steps = {}, step = name => { steps[name] = Date.now() - began; };
  const want = {queue, labels, asked, others, otherAsked, company: job.company};
  // Why (18 Dec 2026, owner: "it's loading way too much… way too slow"): the queue write and a whole new read of the questions (tens of seconds on Notion) came before the drawer.
  // The list already read names the job's question in the usual case: the drawer opens on it at once, and those reads follow behind it (the scope is set again from the fresh list).
  const early = questionsNow().read ? queueScope(questionsNow(), want) : {keys: []};   // only a list read from the store: a cached one would wait for that read inside the open (#4865 review)
  if (early.keys.length) { await openQuestionReview({queue: early.drawer, start: early.keys[0], jobKeys: early.keys, job, stay, onClose: closed => back(job, {...closed, stay, token})}); step('shown'); }
  if (latest !== token) return;
  const queued = await Promise.resolve().then(() => window.pilot.queueJobMissing(job)).catch(error => ({ok: false, reason: String(error?.message || error)}));   // written before the queue is read
  if (queued?.skipped?.length) window.pilot?.uiLog?.('readiness: questions with no stored verdict were not queued', String(queued.skipped.length));   // counts only, never the questions
  if (queued?.unavailable?.length) window.pilot?.uiLog?.('readiness: questions hidden from the answer queue stay on the form', String(queued.unavailable.length));   // counts only, never the questions
  if (!queued?.ok) window.pilot?.uiLog?.('readiness: the job\'s questions were not added to the queue', String(queued?.reason || queued?.error || 'refused').slice(0, 200));   // the queue still opens as it is, never claiming the items are in it
  step('queued');
  if (latest !== token) return;
  await loadQuestions({force: true});
  step('read');
  if (latest !== token) return;
  if (!queued?.ok) toastMessage(t('pagesApplying.queueWriteFailed'), plainError(queued?.reason || queued?.error || t('pagesCommon.tryAgain')), jobPlace(job), 'warn');
  window.pilot?.uiLog?.('readiness: answer press', JSON.stringify({...steps, early: early.keys.length > 0}));   // ms from the press to each step; no question words
  const wanted = [...labels, ...asked, ...others, ...otherAsked];
  const hidden = (queued?.unavailable || []).find(question => wanted.includes(question));   // held on the form only (a consent or one-job verdict)
  const {drawer, keys} = queueScope(questionsNow(), want);   // Fix all: the other drawer's items of this job follow in the same scope
  // Already open on this job from the list read before: the fresh list sets its scope, never a second drawer over it; when it holds none of the job's items (and nothing was saved),
  // the drawer has closed and the routes below say what is still missing.
  if (early.keys.length && rescopeQuestions(keys) === 'kept') { if (hidden) { toastMessage(t('pagesReadinessTab.notQueued', {question: hidden}), t('pagesReadinessTab.answerOnForm'), jobPlace(job), 'warn'); globalThis.document?.dispatchEvent(new Event('answer-refused')); } return; }   // answer-refused: pages/state-watch.js tells that the row offered a question this press cannot take (A61)
  // Why (14 Nov 2026, #4401 Gitar; 17 Dec 2026): when nothing asked for is in the queue (set aside, "Don't keep"), never open the whole queue. Read the check again and name what is still missing (elsewhere(), 13 Dec 2026: a silent return looked broken); unavailable questions stay pending without opening a form (21 Dec 2026 audit).
  const route = queueRoute({hidden, keys});
  if (route === 'elsewhere') window.pilot?.uiLog?.('readiness: none of the job\'s items is in the queue', String(labels.length));
  if (route === 'elsewhere' && !queued?.ok) return;   // Without a verdict, never offer to save an answer outside its queue.
  if (route === 'elsewhere') { await elsewhere(job, queue, labels, asked, queued?.unavailable || [], stay, token); return; }
  if (route === 'queue-and-name') { toastMessage(t('pagesReadinessTab.notQueued', {question: hidden}), t('pagesReadinessTab.answerOnForm'), jobPlace(job), 'warn'); globalThis.document?.dispatchEvent(new Event('answer-refused')); }   // pages/state-watch.js tells that the row offered a question this press cannot take (A61)
  await openQuestionReview({queue: drawer, start: keys[0] || '', jobKeys: keys, job, stay, onClose: closed => back(job, {...closed, stay, token})});
}

/** The hint's "Add it" (pages/feature-hints.js): Fill your details opened on this one fact. `url`: a job whose form lacked it, so it is in the queue first; not there after all (set aside meanwhile): the Profile's own tab. */
export async function openFact({label, url}) {
  const job = url && (shared.allJobs || []).find(each => each.url === url);
  if (job) await Promise.resolve().then(() => window.pilot.queueJobMissing(job)).catch(() => null);
  await loadQuestions({force: true});
  const key = keyFor(questionsNow(), 'details', label);
  if (key) await openQuestionReview({queue: 'details', start: key, jobKeys: [key]});
  else await openDetailsTab();
}
