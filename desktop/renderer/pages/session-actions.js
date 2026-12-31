// Session actions: remove, close, cancel, skip, restart, fill again, resume and pause one application session.
// Moved out of sessions.js (which re-exports them). Guarded by test/unit/main/terminals.test.js and test/unit/main/form-tab-closed.test.js.
import {whileReopening} from '../reopening.js';
import {endSending} from '../ready-sending.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {pressedUnsure} from '../ready-groups.js';
import {shared} from './shared.js';
import {jobsChanged, renderJobs, startedApplying} from './jobs.js';
import {openSession} from './session-log.js';
import {closeDrawer} from './applying-page.js';
import {toastMessage} from './startup.js';
import {logChoice, refreshSessions, sessionJob} from './sessions.js';  // cycle by design: used inside functions only
import {onEveryCopy} from './jobs-copies.js';
import {storeName} from '../store-words.js';
import {jobPlace, sessionPlace} from '../targets.js';
import {pressed} from './press-watch.js';
import {provideDismissToast} from '../dismiss-toast.js';

// An ended application is no longer the open one, and its drawer closes. Why (20 Dec 2026, Remove tried in the demo app): the drawer stayed open on the next job of the list, with that job's main button
// where the pressed one had been. Guard: test/unit/renderer/ended-session-drawer.test.js.
function letGo(item) {
  if (shared.openSessionId !== item.id) return;
  shared.openSessionId = null;
  closeDrawer();
}
// "No, it wasn't": only the question ended; the application stays in the list and its next Send is the person's. -> false: not ended.
async function stays(item) {
  if (item.background) jobsChanged(sessionJob(item), {notSent: true});
  await refreshSessions();
  return false;
}
// Removing a session whose job is still Applying asks whether it was submitted (Applied, or back to Kit ready), so
// a job never stays stuck as Applying; any other job's session just goes.
// After each ending (Close, Cancel, Skip) the job list is read again (jobsChanged): its row is patched only when the session's address found it.
// `said` 'notSent': the button "It was not sent" of a pressed job is the answer, nothing is asked. -> whether the session ended (false: cancelled or refused, said in a toast).
export async function removeSession(item, said) {
  if (sessionJob(item).stage === 'Applying' || pressedUnsure(item.background)) {
    const result = await window.pilot.sessionFinish(item.id, said);
    if (result?.cancelled) return false;
    if (result?.kept) return stays(item);
    if (!result?.ok) { toastMessage(t('pagesSessionStates.notRemoved'), result?.error || t('pagesDynamicSessionReports.m334', {"storeName": storeName()}), sessionPlace(item), 'bad'); return false; }
    jobsChanged(sessionJob(item), result.submitted ? {stage: 'Applied', status: 'applied'} : {stage: 'Kit ready', status: 'saved', ...(pressedUnsure(item.background) ? {notSent: true} : {})});   // notSent: lib/job-flags.js sets it on every later read
    if (result.submitted) { (shared.saidSent ||= new Set()).add(item.id); await refreshSessions();  if (!document.querySelector('.view[data-view="jobs"]').hidden) renderJobs(); return true; }   // the drawer stays on it and says Sent (A106)
  } else await window.pilot.sessionRemove(item.id);
  letGo(item);
  await refreshSessions();
  if (!document.querySelector('.view[data-view="jobs"]').hidden) renderJobs();
  return true;
}
/** "I submitted it": the job is Applied in the store and in the list; `on` (YYYY-MM-DD) the day it was sent, else today. -> whether it was saved; a failure says why. */
export async function markSubmitted(item, on) {
  (shared.saidSent ||= new Set()).add(item.id);   // before the write: the session can leave the list before it answers
  const result = await window.pilot.setStatus(item.url, 'applied', on ? {on} : undefined).catch(error => ({ok: false, error: error.message}));
  if (!result.ok) { shared.saidSent.delete(item.id); toastMessage(t('pagesSession.notMarked'), result.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); return false; }
  jobsChanged(sessionJob(item), {stage: 'Applied', status: 'applied'});   // its Jobs row too
  return true;
}
// Cancel: Claude stops, the form tab closes, the job goes back to Kit ready, the session goes (asked once).
export async function cancelSession(item) {
  if (pressedUnsure(item.background)) return removeSession(item);   // Submit was pressed: the one question is whether it was sent
  const result = await window.pilot.sessionCancel(item.id);
  if (result?.cancelled) return;
  if (!result?.ok) { toastMessage(t('pagesSessionStates.notCancelled'), result?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); await refreshSessions(); return; }
  const job = sessionJob(item);
  jobsChanged(job, {cancelled: true, ...(job.stage === 'Applying' ? {stage: 'Kit ready', status: 'saved'} : {})});   // cancelled: lib/job-flags.js sets it on every later read
  // Why (2026-11-05, owner; 22 Dec 2026, A192): cancellation says only its result, with no internal stages or missing-tab instructions; a press opens the job, which still exists.
  toastMessage(t('pagesSessionStates.cancelled'), '', jobPlace(job.url ? job : item), 'info');
  letGo(item);
  await refreshSessions();
  if (!document.querySelector('.view[data-view="jobs"]').hidden) renderJobs();
}
/** Dismiss job: give up on it. Its fill stops, the form tab closes, the job goes to Dismissed and the session leaves, with no question; the toast's Undo brings the job back (owner, 21 Dec 2026: "Yes, add Undo (Recommended)"). */
export async function skipSession(item) {
  const result = await window.pilot.sessionSkip(item.id);
  if (result?.cancelled) return;   // already ending: the first press goes on
  if (!result?.ok) { toastMessage(t('pagesSessionStates.notSkipped'), result?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); await refreshSessions(); return; }
  jobsChanged(sessionJob(item), {stage: 'Dismissed', status: 'dismissed'});
  if (item.background?.reason === 'posting_gone') toastMessage(t('pagesReadyTab.postingRemoved'), t('pagesReadyTab.postingRemovedWhere', {jobs: t('screenCommon.jobs'), list: t('helpers.stageDismissed'), save: t('pagesCommon.save')}), jobPlace(sessionJob(item)), 'info');   // words-ok: our own hand-off reason id
  else dismissedToast(sessionJob(item), {...item, copies: [item.url]}, result.closed);
  letGo(item);
  await refreshSessions();
  if (!document.querySelector('.view[data-view="jobs"]').hidden) renderJobs();
}
/** "Job dismissed" with its Undo, for the application or checked job `about` ({url, title, company, copies}); `closed` false: its form's tab was not found, so the person closes it. */
export function dismissedToast(job, about, closed = true, {note = '', onUndone = () => {}} = {}) {
  toastMessage({title: t('pagesSessionStates.jobDismissed'), body: closed ? [about.title, about.company, note].filter(Boolean).join(' · ') : t('pagesSessionStates.skipMissingTab'), target: jobPlace(job), tone: closed ? 'info' : 'warn',
    action: {label: t('pagesCommon.undo'), run: () => undoDismiss(job, about, onUndone)}});
}
provideDismissToast(dismissedToast);
/** Undo of a dismissal: the job's earlier stage, only on the links that action dismissed. It starts nothing: the job is back in the list, and applying is the person's press. */
async function undoDismiss(job, about, onUndone = () => {}) {
  const result = await onEveryCopy({url: about.url, copies: about.copies}, url => window.pilot.undoDismiss(url));
  if (!result?.ok) { toastMessage(t('pagesJobs.notChanged'), result?.error || t('pagesCommon.tryAgain'), jobPlace(job), 'bad'); return; }
  onUndone();
  jobsChanged(job, {stage: result.stage, status: result.status, cancelled: false});
  toastMessage(t('pagesSessionStates.jobBack'), t('pagesSessionStates.jobBackNote'), jobPlace(job), 'good');
  if (!document.querySelector('.view[data-view="jobs"]').hidden) renderJobs();
}
const dismissing = new Set();   // addresses of the checked jobs being dismissed
/** Whether checked job `job` is being dismissed now: its row says so and cannot be pressed. */
export const isDismissing = job => dismissing.has(job.url);
/** Dismisses a checked job that has no application yet (Needs you), as its row in Jobs does, with the same Undo. A refusal says why and changes nothing. */
export async function dismissJob(job) {
  if (dismissing.has(job.url)) return;
  const draw = () => document.dispatchEvent(new Event('sessions-loaded'));   // Applying draws Needs you again
  dismissing.add(job.url);
  draw();   // the store can take seconds: the row says so from the press
  try {
    const result = await onEveryCopy(job, url => window.pilot.setStatus(url, 'dismissed'));
    if (!result?.ok) { toastMessage(t('pagesSessionStates.notSkipped'), result?.error || t('pagesCommon.tryAgain'), jobPlace(job), 'bad'); return; }
    jobsChanged(job, {stage: result.stage || 'Dismissed', status: 'dismissed'});
    dismissedToast(job, job);
  } finally { dismissing.delete(job.url); draw(); }
}
// Start again: this session closes and a new one starts on the same job (asked once, in a dialog).
export async function restartSession(item) {
  const result = await window.pilot.sessionRestart(item.id);
  if (result?.cancelled || result?.needsExtension) return;   // needsExtension: the install dialog is open (extension-needed.js)
  if (!result?.ok) { toastMessage(t('pagesSessionStates.notRestarted'), result?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); await refreshSessions(); return; }
  startedApplying(sessionJob(item));
  await refreshSessions();
  if (result.session?.id) openSession(result.session.id);
}
const CAPPED_WORDS = {captcha: 'pagesReadyTab.cappedCaptcha', limit: 'pagesReadyTab.cappedLimit', unconfirmed: 'pagesReadyTab.cappedUnconfirmed'};   // lib/fill-again.js refillMode
// Continue: a background application whose form page is gone goes on in its own mode and under its own id (lib/fill-again.js). Shared by the drawer and Ready to send.
// Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): the press said nothing for ~10 s (the store reads before the answer), then moved the view to the new session's
// stage (openSession's stage event: the Filling tab), so the person's next click landed on another session. It says so at once, and the view never moves: a drawer showing the old run follows the new one.
export async function fillAgainSession(item) {
  pressed('continue', item.id);
  const result = await whileReopening(item.id, () => { const answer = window.pilot.sessionFillAgain(item.id); void refreshSessions(); return answer; });
  if (result?.cancelled || result?.needsExtension) { await refreshSessions(); return; }
  if (!result?.ok) { toastMessage(t('pagesReadyTab.fillAgainFailed'), result?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); await refreshSessions(); return; }
  endSending(item.id);
  startedApplying(sessionJob(item));
  // Owner, 19 Dec 2026, via 27: a Full automation job filled again in Background says why (lib/fill-again.js refillMode).
  if (result.answersLost) toastMessage({title: t('pagesReadyTab.fillingAgain'), body: t('pagesReadyTab.noCopy'), target: sessionPlace(item), tone: 'info', kept: true});   // lib/open-flow.js
  if (result.capped) toastMessage({title: t('pagesReadyTab.fillingAgain'), body: t(CAPPED_WORDS[result.capped]), target: sessionPlace(item), tone: 'info', kept: true});
  const next = result.sessions?.[0];
  if (next && shared.openSessionId === item.id) shared.openSessionId = next;
  await refreshSessions();
}
// Claude again, in this session's conversation (the app was closed, or the session stopped). The log opens to show it.
export async function resumeSession(item) {
  const result = await window.pilot.sessionResume(item.id);
  if (result?.cancelled) return;   // Not now in the first-Apply dialog
  if (!result?.ok) { toastMessage(t('pagesSessionStates.notResumed'), result?.error || t('pagesSessionStates.claudeFailed'), sessionPlace(item), 'bad'); return; }
  logChoice[item.id] = true;
  shared.termShownFor = null;
  await refreshSessions();
}
/** Pauses the Claude working on `item`. */
export function pauseSession(item) { window.pilot.sessionWrite(item.id, '\x1b'); }  // Esc interrupts Claude
