// Register the real session IPC flows with injected app services, so scenarios exercise the same handlers as Electron.
import fs from 'node:fs';
import {answerChainsFor} from './answer-chain.js';
import {chromeMove} from './one-live-form-wiring.js';
import path from 'node:path';
import {backgroundApplyFor} from './background-apply-controller.js';
import * as terminals from './terminals.js';
import * as sessionRuns from './session-runs.js';
import * as transcript from './transcript.js';
import * as quitDialog from './quit-dialog.js';
import {sessionIpc} from './session-contracts.js';
import {closeFormTab, openFormTab} from './form-tab.js';
import {sessionsNamedIn} from './session-tab.js';
import {keepForJob} from './ready-handoff.js';
import {UNSURE, beingSentNow, moveOut} from './one-live-form.js';
import {cloudRunsOf} from './cloud-runs.js';
import {readHandoff} from './live-view-handlers.js';
import {pausedUntil} from './linkedin-session.js';

// Close a session's form tab and say whether it is closed. A tab the app already knows is gone needs no wait: asking its page
// to close costs the whole 6 s timeout when nobody answers (a cancel took 5-10 s with no sign of life, 3 Oct 2026).
export async function closeSessionTab({review, closeTab}, old) {
  if (review.tabOpen?.(old.id) === false) return true;
  return (await review.delivered(old.id, 6000)) || await closeTab({id: old.id, boundTab: review.tabOf(old.id)});
}

import {knockoutAnswered} from './knockout-counts.js';
import {cleanUse} from './proposal-use.js';
import * as learnedAnswers from './learned.js';
import {boardName} from './control-events.js';
import {stopFrom} from './stop-all.js';
import {demoPath} from './demo.js';
import {SHOW_RESUME_CLAUDE} from '../renderer/claude-help.js';
import {beingSent, cancellable} from '../renderer/session-state.js';
import * as journal from './session-journal.js';
import {pressedUnsure} from '../renderer/ready-groups.js';
import {appliedAgain, leaveOut, skipCancelled} from './scheduled-apply.js';
import {startUnknownSettle} from './unknown-settle.js';
import {reportProblem} from './problem-report.js';
import {applicationReport} from './application-report.js';
import {applyFlowWatch} from './apply-flow-watch.js';
import {hadAnswers, openFlow, storeRoute} from './open-flow.js';
import {trackEnding} from './ending-flow.js';
import {fillAgain} from './fill-again.js';
import {isPlaceless} from './placeless-permits.js';
import {answerHeld} from './held-answer.js';
import {createBackgroundApplyStore} from './background-apply-store.js';
import {WINDOW_MS} from './tab-expect.js';
import {jobCode} from './job-page-handlers.js';
import {draftKeeping} from './draft-keeping.js';
import {keptFormsFor} from './kept-forms.js';
import {trackHeld, trackUse} from './answer-flow.js';
import {isAgreement, keepAnswer} from './after-check-answers.js';
import {atCheck} from '../renderer/at-check.js';
import {sendOwnerFor} from './send-owner.js';
import {asComing, startComing} from './background-continue.js';
import {QUESTION_MAX} from './same-question.js';
import {calledOff} from './phone-apply.js';

const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };   // a job's site, '' for no address

/** -> the session listener for terminals.onChange: each change also writes the live step log, and a new step of the log tells the window ('journal': the Sessions page redraws if shown). */
export function watchSessions(toWindow, storage) {
  journal.onChange(() => toWindow('session', 'journal', {}));
  startComing(terminals.list());
  applicationReport.restored(terminals.list());   // main.js calls this once, after the kept sessions and their forms are back
  return (event, payload) => {
    if (event === 'update') { journal.observe(payload); appliedAgain(storage, payload); }   // before the window hears it: the job list it reads has no old mark
    applyFlowWatch.session(event, payload);   // how each application ends, for Flow health
    openFlow.session(event, payload);   // and how long the person waited for the form to open
    applicationReport.session(event, payload);
    toWindow('session', event, asComing(payload));
  };
}
const REOPEN_MS = 15 * 1000;
// Why (7 Nov 2026, #3407): a cold Chrome can take time to report its form tab; wait for the same window the tab tracker uses.
const OPEN_ACK_INTERVAL_MS = 500;
export function registerSessionHandlers({ipcMain, appLog, storage, getWindow, dialog, nativeImage, here,
  DEMO, extensionGate = () => null, apply, pipeline, review, server, claudeConsent, getRecipeReporter = () => null, version = '',
  closeTab = closeFormTab, focusTab = openFormTab, verifyOpenedTab = !DEMO && process.platform === 'darwin',
  pause = ms => new Promise(resolve => setTimeout(resolve, ms)), background = () => backgroundApplyFor(storage), keepHandoff = keepForJob, backgroundRun = url => createBackgroundApplyStore(storage).read(url),
  learnUse = {remember: (labels, about) => learnedAnswers.rememberDefaults(storage, labels, about), save: payload => learnedAnswers.save(storage, payload)}}) {
  // A159: a "Was it sent?" a day old is settled by the Gmail check's own evidence, and reported only when it cannot be (lib/unknown-settle.js); nothing there fills or sends.
  if (!DEMO) startUnknownSettle({pipeline, storage, terminals, background, leaveOut, log: appLog, report: said => reportProblem({...said, signal: 'state', check: 'sent-unknown-long'})});
  const reopenedAt = new Map();   // session id -> when Reopen last opened its form: a second press inside REOPEN_MS opens nothing
  const reopening = new Map();   // session id -> the pending extension acknowledgement shared with a second press
  const checkedSessions = sessionIpc(ipcMain, appLog);
  // Store writes one at a time: each is its own engine process, and Cancel all closes many tabs at once (SQLite locks, Notion's rate limit).
  let storeTail = Promise.resolve();
  const storeTurn = work => { const result = storeTail.then(work); storeTail = result.catch(() => {}); return result; };
  // Ends one application's fill and its tab. -> {closed}, or {why: 'sending'} when its Submit is out: then nothing was touched.
  async function endRun(old) {
    const retired = old.background ? await background().cancel(old.id) : null;
    if (retired?.why === 'unsure') return retired;   // its saved run could not be read and a Submit was pressed: it is asked about, nothing of it ends
    if (retired?.why === 'sending') return retired;   // the store knows better than this list: its press is out, so nothing of it is stopped or closed (A34)
    terminals.stop(old.id);
    review.queueClose(old.id);
    return retired || {closed: await closeSessionTab({review, closeTab}, old)};
  }
  // Each cancel and dismissal, told to Flow health from the person's yes to its end (lib/ending-flow.js).
  const tracked = (flow, old, work) => trackEnding(flow, old.background ? 'background' : 'chrome', work, () => review.tabOpen?.(old.id) === true);
  // One application cancelled, the person already asked: its fill stops, its tab (Chrome's or the hidden browser's) closes, the job goes back to Kit ready, the session leaves.
  // Read again here: while the question was open it may have been submitted, or started sending (session-state.js cancellable); then it is left alone ({ok: true, skipped}).
  async function cancelOne(id) {
    const old = terminals.get(id);
    if (!old || !cancellable([old]).length) return {ok: true, skipped: true};
    return tracked('cancel', old, say => endCancelled(old, say));
  }
  async function endCancelled(old, say) {
    const started = Date.now();
    const ended = await endRun(old);
    if (ended.why === 'sending') { say.leftAlone(); return {ok: true, skipped: true}; }
    if (ended.why === 'unsure') { say.leftAlone(); return UNSURE; }
    const closed = ended.closed;
    say.store();
    const reset = DEMO ? {ok: true} : await storeTurn(() => pipeline.unapply(storage, old.url, {by: 'you'})).catch(error => ({ok: false, error: error.message}));
    if (!reset.ok) return {ok: false, error: `Notion: ${reset.error || 'not updated'}. The session stays; try again.`, closed};
    if (!DEMO) { skipCancelled(storage, old.url); answerChainsFor(storage).forget(old.url); }
    appLog('sessions', 'cancelled by the user: job back to Kit ready, session removed', {id: old.id, closed: !!closed, ms: Date.now() - started});
    terminals.setOutcome(old.id, 'cancelled');
    terminals.remove(old.id);
    return {ok: true, closed};
  }
  const ask = async ({message, detail, buttons}, popup) => (await dialog.showMessageBox(getWindow() && !getWindow().isDestroyed() ? getWindow() : undefined,
    {popup, type: 'none', icon: nativeImage.createFromPath(path.join(here, 'assets', 'icon.png')), buttons, defaultId: 1, cancelId: 1, message, detail})).response === 0;
  checkedSessions.handle('sessionCancel', async (_, id) => {
    const old = terminals.get(String(id));
    if (!old) return {ok: false, error: 'This session is no longer in the list.'};
    if (old.cancelling) return {ok: false, cancelled: true};   // already ending: a second press asks and writes nothing twice
    if (pressedUnsure(old.background)) return finish(old);
    if (beingSent(old)) return beingSentNow(old.company);
    if (!await ask(quitDialog.cancel(old.company), 'cancel-application')) return {ok: false, cancelled: true};
    // Why (17 Dec 2026, the owner's run: one Cancel took 1.2-6.6 s, the store write, and its row looked unchanged until it left): the row says "Cancelling…" from the yes, as Cancel all does.
    terminals.setCancelling(old.id, true);
    const result = await cancelOne(old.id).catch(error => ({ok: false, error: String(error?.message || error)}));
    if (!result.ok || result.skipped) terminals.setCancelling(old.id, false);   // refused: back to its own state
    return result;
  });
  // Why (5 Nov 2026, owner: "remove the "Stop extension" button. And we should add another button isntead which woudl be … "Cancel all applications""): every
  // application not finished yet (filling, queued, waiting on the person, ready) is cancelled the one way Cancel application does it, after one question. The Stop
  // switch is not pressed: closing each tab ends its work, and a Stop would hold the next batch for STOP_ASK_MS (lib/server-hooks.js). Stop stays in ⌘K and ⋯.
  checkedSessions.handle('sessionsCancelAll', async () => {
    let open = cancellable(terminals.list()).filter(item => !item.cancelling);   // a second press while the first works asks and cancels nothing twice
    if (!open.length) return {ok: true, count: 0};
    const batch = DEMO ? null : background().queueing?.();   // the batch still being queued at the press
    if (!await ask(quitDialog.cancelAll(open), 'cancel-all-applications')) return {ok: false, cancelled: true};
    calledOff({all: true});   // also an Apply pressed on the iPhone that has not started yet (lib/phone-apply.js)
    // Why (21 Dec 2026, A57): a batch's rows appear one by one while it queues, and those that came after the press started although the person had said Cancel all.
    batch?.stop();
    for (const url of batch?.urls() || []) skipCancelled(storage, url);   // a job ended before it had a row is cancelled all the same: no schedule sends it by itself
    const late = new Set(batch?.ids() || []), asked = new Set(open.map(item => item.id));
    open = cancellable(terminals.list()).filter(item => !item.cancelling && (asked.has(item.id) || late.has(item.id)));
    // Why (7 Nov 2026, owner: "Cancel all gives no feedback while it works… only a greyed button and the old list still showing"): the store is written one job at a time, so the last
    // row leaves seconds after the yes. Every row says "Cancelling…" from the yes (the window reads it in the session list) and leaves, or goes back to its state, at its own end.
    for (const old of open) terminals.setCancelling(old.id, true);
    // All at once: a tab that does not answer costs its own wait, not every later one's (review of [ap] 3/7). A throw is that application's failure only.
    const results = await Promise.all(open.map(old => cancelOne(old.id).catch(error => ({ok: false, error: String(error?.message || error)}))
      .then(result => { if (!result.ok || result.skipped) terminals.setCancelling(old.id, false); return result; })));   // a refused or skipped one stops saying "Cancelling…" at its own end
    const failed = open.filter((_, i) => !results[i].ok).map(old => old.company || old.id);
    const count = results.filter(result => result.ok && !result.skipped).length;
    appLog('sessions', 'Cancel all applications', {asked: open.length, cancelled: count, failed: failed.length});
    return failed.length ? {ok: false, count, error: `Not cancelled: ${failed.join(', ')}. Try again.`} : {ok: true, count};
  });
  // Dismiss job: give up on the job. Claude stops, the form tab closes, the job is Dismissed in Notion (hidden from the
  // list, as Dismiss in its menu), the session goes. No question: the button says it.
  checkedSessions.handle('sessionSkip', async (_, id) => {
    const old = terminals.get(String(id));
    if (!old) return {ok: false, error: 'This session is no longer in the list.'};
    if (old.cancelling) return {ok: false, cancelled: true};
    if (pressedUnsure(old.background)) return UNSURE;
    if (beingSent(old)) return beingSentNow(old.company);
    // Why (owner, 21 Dec 2026: "Cancelling an application, doesn't show any loading/progress state"): two store writes follow, 6-9 s measured; its row and drawer say so from the press.
    terminals.setCancelling(old.id, true);
    const result = await tracked('dismiss', old, say => skipOne(old, say)).catch(error => ({ok: false, error: String(error?.message || error)}));
    if (!result.ok) terminals.setCancelling(old.id, false);   // refused: back to its own state
    return result;
  });
  async function skipOne(old, say) {
    const started = Date.now(), ended = await endRun(old);
    if (ended.why === 'sending') { say.leftAlone(); return beingSentNow(old.company); }
    if (ended.why === 'unsure') { say.leftAlone(); return UNSURE; }
    say.store();
    const closed = ended.closed;
    // Applying is undone first (back to what it was: Kit ready), then the job is dismissed.
    const reset = DEMO ? {ok: true} : await pipeline.unapply(storage, old.url).catch(error => ({ok: false, error: error.message}));
    if (!reset.ok) return {ok: false, error: `Notion: ${reset.error || 'not updated'}. The session stays; try again.`, closed};
    const dismissed = DEMO ? {ok: true} : await pipeline.setStatus(storage, old.url, 'dismissed', {by: 'you'}).catch(error => ({ok: false, error: error.message}));
    if (dismissed.ok === false) return {ok: false, error: `Notion: ${dismissed.error || 'could not dismiss the job'}. Dismiss it from its menu.`, closed};
    appLog('sessions', `skipped by the user: job dismissed, session removed`, {id: old.id, closed: !!closed, ms: Date.now() - started});
    terminals.setOutcome(old.id, 'cancelled');
    terminals.remove(old.id);
    return {ok: true, closed};
  }
  // A new session on the same job, this one closed (its statistics are kept in Notion): in Chrome (a form session, the
  // extension fills it) or with Claude, as the person chose. Start again never starts Claude by itself.
  const details = old => ({title: old.title, company: old.company, location: old.location, workMode: old.workMode});
  const restartAs = async (old, how) => {
    if (how === 'claude' && !SHOW_RESUME_CLAUDE) return {ok: false, error: 'Applying by session is not available in this version. Use Fill in Chrome.'};
    if (how === 'claude' && !(await claudeConsent())) return {ok: false, error: 'Apply with Claude is off. Allow it in Settings.'};
    const missing = how === 'claude' || DEMO ? null : extensionGate();   // a Chrome form with no extension to fill it: install it first
    if (missing) return missing;
    terminals.setOutcome(old.id, 'restarted');
    // The new session first, then the old one goes: removed first, the page fell to another session for a moment (owner, 8 Oct 2026).
    const started = how === 'claude' ? await apply.claudeOne(storage, old.url, undefined, undefined, undefined, details(old))
      : DEMO ? apply.openOne(old.url, {session: old.id}) : await apply.applyOne(storage, old.url, details(old), {move: chromeMove(storage)});
    appLog('sessions', `started again by the user: ${how}`, {id: old.id, kind: old.kind, ok: !!started?.ok, next: started?.session?.id || ''});
    if (started?.session?.id) terminals.show(started.session.id);
    if (started?.ok) terminals.remove(old.id); else terminals.setOutcome(old.id, '');
    return started;
  };
  // "Open in my browser" on a hidden-browser session (owner's live view design, 28 Oct 2026): a hidden browser has no window to show, so the held page's
  // hand-off (its address, cookies, storage and filled fields: Ready to send's ready-handoff.js) is kept for the job's addresses, the hidden tab closes, and
  // the same job opens in the person's Chrome, where the extension puts the page back and its normal fill takes over. Nothing is submitted.
  const openInChrome = async old => {
    const missing = DEMO ? null : extensionGate();   // asked before the form is given away: without the extension nothing could put it back, and the card stays as it was
    if (missing) return missing;
    const moved = await moveOut(old, {background: background(), read: readHandoff, keep: keepHandoff, served: async id => cloudRunsOf(storage)?.handoff(id)});
    if (!moved.ok) return moved;
    return restartAs(old, 'chrome');
  };
  // Fill it again: a background application whose form page is gone (lib/fill-again.js); `backgroundRun(url)` only reads the job's stored run (its choice stamp and eligibility).
  // Why (21 Dec 2026, owner via coordinator 27, A63/A65 round; A331, 24 Dec 2026: a refusal the browser caused marks the row, noteStuck/clearStuck): while an application is being cancelled (6-9 s) a press on Continue or Fill it again could start a new fill while the job goes back to Kit ready; the cancel finishes first, then the person may apply again; and whether a copy was kept is asked here, at the press, so a form started over is said to the person (31 Dec 2026).
  checkedSessions.handle('sessionFillAgain', (_, id) => (terminals.get(String(id))?.cancelling ? {ok: false, cancelled: true} : fillAgain(terminals.get(String(id)), {noteStuck: terminals.noteStuck, clearStuck: terminals.clearStuck, controller: background(), read: backgroundRun, told: work => openFlow.continued(storeRoute(storage.settings()), () => hadAnswers(terminals.get(String(id)), background().heldParts?.keeper), work, () => background().heldParts?.keeper?.has(String(id), terminals.get(String(id))?.url) === false), linkedinPaused: () => pausedUntil(storage) > Date.now(), log: appLog})));
  // What they pick or type in the drawer, kept with its session at once (A112, lib/kept-drafts.js).
  const draftOf = draftKeeping(() => keptFormsFor(storage).drafts, appLog);
  checkedSessions.handle('sessionDrafts', (_, id) => ({drafts: draftOf.of(String(id))}));
  checkedSessions.handle('sessionDraft', (_, id, question, value, why, was) => draftOf.put(String(id), question, value, why, terminals.get(String(id))?.background?.asks, was));
  // Continue filling on a held form: the person's answers into the page it holds, then the run goes on there (lib/held-answer.js); {gone: true} sends the window to Fill it again. Logged without values.
  checkedSessions.handle('sessionAnswerHeld', async (_, id, answers, more = false) => {
    const result = await trackHeld(() => answerHeld(terminals.get(String(id)), answers, background().heldParts, {more: more === true}));   // lib/answer-flow.js: the page taking the answers, or not, is counted (A122)
    appLog('apply', 'held form answered in its page', {session: String(id), ok: !!result.ok, gone: !!result.gone, written: (result.written || []).filter(each => each.ok).length, more: more === true, judged: !!result.judged});
    return {...result, formOnly: (Array.isArray(answers) ? answers : []).map(each => String(each?.label || '')).filter(label => isPlaceless(storage, label))};   // never offered for later applications (lib/placeless-permits.js)
  });
  checkedSessions.handle('sessionRestart', async (_, id) => {
    const old = terminals.get(String(id));
    if (!old) return {ok: false, error: 'This session is no longer in the list.'};
    if (old.cancelling) return {ok: false, cancelled: true};   // being cancelled: the cancel finishes first (the Jobs row says Cancelling…)
    if (pressedUnsure(old.background)) return UNSURE;
    // Always in Chrome, no question (owner, 9 Oct 2026: "start with Chrome always; Claude should be only a safety net"): the extension fills the
    // form; where it can't finish, the card and the panel offer Claude as they already do.
    return old.background ? openInChrome(old) : restartAs(old, 'chrome');
  });
  async function keepEditedAnswer(row, label, value) {
    const job = String(row.url || ''), host = hostOf(job), item = {label: label.slice(0, QUESTION_MAX), value, kind: 'text'};
    // One label is asked, so use its sole verdict even when punctuation changed the returned key (#4860).
    const defaults = await learnUse.remember([item.label], {confirmedUse: true, company: String(row.company || ''), host}).catch(() => ({}));
    const remember = Object.values(defaults || {})[0] === true;
    const saved = await learnUse.save({host, job, items: [{...item, remember}]}).catch(() => ({ok: false}));
    if (!saved?.ok) appLog('review', 'an answer could not be kept', {id: row.id});
    return {ok: saved?.ok === true, remembered: saved?.ok === true && remember && Number(saved?.count) > 0};
  }
  // Why (#4860, owner, 18 Dec 2026, "ask once and reuse"; QA N12): a used answer can teach future forms after the employer field keeps it.
  // The session's contact editor has its own save action after readback; all other fields use the scoped learner.
  checkedSessions.handle('sessionFillField', async (_, id, label, raw, contactEdit = false) => {
    const value = raw.trim();
    if (!value) return {ok: false, error: 'Write an answer first.'};
    if (value.length > 200) return {ok: false, error: 'Enter this longer answer in the form.'};
    if (DEMO) return {ok: true};
    const row = terminals.get(id);
    if (!row) return {ok: false, error: 'This session is no longer in the list.'};
    appLog('review', 'fill one field asked from the session page', {id, field: label.slice(0, 60)});
    if (atCheck(row.background)) {   // nothing is typed while a check stands: kept for this job, and written once the person passed it (A216)
      const whole = review.fullLabel(id, label), state = review.allStates().find(item => item.id === String(id));
      if (isAgreement(state, whole) || !keepAnswer(keptFormsFor(storage), id, whole, value)) return {ok: false};
      appLog('review', 'an answer is kept until the check is passed', {id});
      return {ok: true, afterCheck: true};
    }
    const outcome = await trackUse(() => review.waitForFill(id, label, value));   // lib/answer-flow.js: a Use the page did not take is counted (A122)
    if (outcome === 'unavailable') return {ok: false, unavailable: true};
    if (outcome !== 'filled') return {ok: false};
    if (contactEdit) return {ok: true};
    const {remembered} = await keepEditedAnswer(row, review.fullLabel(id, label) || label, value);
    return {ok: true, remembered};
  });
  // A manually typed answer put in the takeover queue has its own explicit save path and uses the same scope policy.
  checkedSessions.handle('sessionRememberQueuedAnswer', async (_, id, label, raw) => {
    const value = raw.trim(), row = terminals.get(id);
    if (!row || !label.trim() || !value || value.length > 300) return {ok: false};
    if (DEMO) return {ok: true, remembered: true};
    return keepEditedAnswer(row, review.fullLabel(id, label) || label, value);
  });
  // What the person did with a proposed answer (lib/proposal-use.js): fixed words, counted by the form's board and this app's version.
  checkedSessions.handle('sessionProposalUse', (_, id, given, act) => {
    const source = given === 'fill_knockout' ? 'fill_guess' : given;   // the site counts it with the other likely answers; on its own it goes to lib/knockout-counts.js
    if (source !== given) knockoutAnswered(act);
    const state = review.allStates().find(item => item.id === String(id));
    let host = '';
    try { host = new URL(String(state?.url || terminals.get(String(id))?.url || '')).hostname; } catch { /* no address */ }
    const use = cleanUse({board: boardName(host), source, act, v: version});
    if (!use) return {ok: false};
    if (act !== 'shown') appLog('review', `proposed answer ${act}`, {id, source, board: use.board});   // the decision, never the value
    getRecipeReporter()?.proposalUse(use);
    return {ok: true};
  });
  // The Stop button (owner, 13 Oct 2026): the extension is asked to stop everything it does (it hears it in the answer to its next report, extension/stop.js), and the live forms say
  // "Stopped" at once; the extension's own word that it stopped (its popup, its page button, Chrome's Cancel on the debugging bar) marks them the same way. Reopen form starts one again.
  checkedSessions.handle('sessionsStopExtension', () => {
    const request = server.requestStop();
    const {marked} = stopFrom(terminals, {source: 'user'});
    void background().stopMany(marked).catch(error => appLog('apply', `stopped forms not handed over: ${error.message}`));
    appLog('extension', 'Stop pressed in the app: the extension is asked to stop, live forms say Stopped', {request, marked: marked.length});
    return {ok: true};
  });
  checkedSessions.handle('sessionReopen', async (_, id, stale) => {
    const old = terminals.get(String(id));
    if (!old) return {ok: false, error: 'This session is no longer in the list.'};
    if (pressedUnsure(old.background)) return UNSURE;
    if (old.background) return openInChrome(old);
    if (reopening.has(old.id)) return reopening.get(old.id);
    // No question (owner, 8 Oct 2026): the card already says Reopen fills the form again from your kit, so what the page held
    // from the closed tab is cleared and the form opens in a new tab. Claude is never started here; Start again is for that.
    // The tab may still be open under another address (redirected to the employer's own site, 15 Oct 2026: two presses opened two new tabs): its fill mark
    // names it on any host in any window (lib/session-tab.js), so it is focused instead, and a form is opened only when no tab carries the mark.
    // A stopped session opens a NEW tab, as its card says ("the form already open in Chrome is left as it is"): focusing the stopped tab started nothing (owner, 27 Oct 2026).
    const stopped = old.stuck === 'stopped';
    const live = stopped ? 'none' : await focusTab({id: old.id, boundTab: review.tabOf(old.id)}).catch(() => 'none');
    if (live === 'tab') { appLog('review', `tab gone ${old.id}: its tab is open (marked), focused it instead of reopening`, {kind: old.kind}); return {ok: true, reset: false, focused: true}; }
    if (Date.now() - (reopenedAt.get(old.id) || 0) < REOPEN_MS) {
      appLog('review', `tab gone ${old.id}: reopen pressed again while the form opens, nothing more opened`);
      return reopening.get(old.id) || {ok: true, reset: false, focused: false};
    }
    const reset = !!stale || stopped;
    if (reset) { review.forget(old.id); terminals.clearStuck(old.id); }
    appLog('review', `tab gone ${old.id}: ${reset ? 'cleared the closed tab\'s state, reopening' : 'nothing to clear, reopening'}`, {kind: old.kind});
    reopenedAt.set(old.id, Date.now());
    // From the first step, the job posting (owner, 16 Oct 2026: a form's saved address lost its site session and showed an error): its Apply leads to the form again.
    const priorTab = String(review.tabOf(old.id) || '');
    const opened = apply.openOne(old.url, {session: old.id, reuse: true});   // the same session: its new tab carries its id
    if (!opened.ok) { reopenedAt.delete(old.id); appLog('review', `tab gone ${old.id}: could not reopen`, {reset, error: opened.error || ''}); return {ok: false, error: opened.error}; }
    appLog('review', `tab gone ${old.id}: asked the browser to reopen the form`, {reset});
    // Why (7 Nov 2026, #3443 review; 12 Nov 2026, #3408): reused means the extension already reports this tab open; its id need not change, and the reopen is logged here as it is on confirmation.
    if (!verifyOpenedTab || opened.reused) { terminals.noteReopened(old.id); return {ok: true, reset}; }
    const confirmation = (async () => {
      for (let elapsed = 0; elapsed <= WINDOW_MS; elapsed += OPEN_ACK_INTERVAL_MS) {
        const boundTab = String(review.tabOf(old.id) || '');
        if (boundTab && boundTab !== priorTab) {
          appLog('review', `tab gone ${old.id}: extension confirmed the reopened form tab`, {reset});
          terminals.noteReopened(old.id);
          return {ok: true, reset};
        }
        if (elapsed < WINDOW_MS) await pause(OPEN_ACK_INTERVAL_MS);
      }
      const error = 'Jobadabra did not confirm the form tab in Chrome. Check that Chrome is open and the extension is active, then try again.';
      reopenedAt.delete(old.id);
      appLog('review', `tab gone ${old.id}: the extension did not confirm the reopened form tab`, {reset});
      return {ok: false, error};
    })();
    reopening.set(old.id, confirmation);
    try { return await confirmation; }
    finally { if (reopening.get(old.id) === confirmation) reopening.delete(old.id); }
  });
  // Apply with Claude sessions inside the app (lib/terminals.js): the dock, the session page and its terminal.
  // Demo mode: fictional sessions (demo/sessions.json) for screenshots; nothing runs.
  const demoSessions = () => JSON.parse(fs.readFileSync(demoPath(here, 'sessions.json'), 'utf8'));
  checkedSessions.handle('sessions', () => {
    const started = Date.now();
    const list = DEMO ? demoSessions() : terminals.list().map(asComing).map(item => (item.background ? {...item, journal: journal.journalOf(item.id)} : item));
    // Why (21 Dec 2026, owner): Needs you must identify a posting even when its job row hasn't loaded.
    const identified = list.map(item => item.url?.trim() ? {...item, jobCode: jobCode(item.url)} : item);
    const ms = Date.now() - started;
    if (ms >= 50) appLog('sessions', 'list was slow', {count: list.length, ms});
    return identified;
  });
  const demoOutput = () => (process.env.JOBADABRA_DEMO_OUTPUT ? fs.readFileSync(process.env.JOBADABRA_DEMO_OUTPUT, 'utf8')  // a recorded session
    : '\x1b[2m19:10:02\x1b[0m \x1b[32m✓\x1b[0m Loaded your application, Profile and answers from Notion\r\n\x1b[2m19:10:06\x1b[0m \x1b[32m✓\x1b[0m Opened the posting in Chrome\r\n' +   // about Notion
      '\x1b[2m19:10:09\x1b[0m \x1b[33m!\x1b[0m Location: San Francisco, CA · On-site\r\n\x1b[2m19:10:11\x1b[0m \x1b[35m⏸\x1b[0m Paused before opening the form. Waiting for your reply…\r\n\r\n\x1b[1m>\x1b[0m ');
  checkedSessions.handle('sessionOutput', (_, id) => (DEMO ? demoOutput() : terminals.output(String(id))));
  // The log's screen when it opens (see terminals.snapshot); JOBADABRA_DEMO_OUTPUT replays a recorded session in demo mode.
  // A finished session as a conversation (its Claude Code transcript), for the log's page-text view.
  checkedSessions.handle('sessionTranscript', (_, id) => {
    const record = DEMO ? null : terminals.record(String(id));
    const file = DEMO ? demoPath(here, 'transcript.jsonl') : record?.transcript;
    const talk = file ? transcript.conversation(file) : null;
    if (talk?.length || DEMO || !record?.runPage) return talk;
    // The Mac's transcript is gone (Claude Code deletes old ones): the copy on the session's Agent Runs row.
    return sessionRuns.loadConversation(storage, record.runPage).catch(() => null);
  });
  checkedSessions.handle('sessionSnapshot', (_, id) => (DEMO ? terminals.snapshotOf(demoOutput()) : terminals.snapshot(String(id))));
  checkedSessions.handle('sessionWrite', (_, id, data) => terminals.write(String(id), data));
  checkedSessions.handle('sessionResize', (_, id, cols, rows) => terminals.resize(String(id), Number(cols), Number(rows)));
  checkedSessions.handle('sessionStop', (_, id) => terminals.stop(String(id)));
  checkedSessions.handle('sessionResume', async (_, id) => (await claudeConsent()) ? apply.resumeSession(storage, String(id)) : {ok: false, error: 'Cancelled.'});
  checkedSessions.handle('sessionRemove', async (_, id) => {
    const old = terminals.get(String(id));
    if (pressedUnsure(old?.background)) throw new Error(UNSURE.error);
    if (old?.background) {
      const retired = await background().cancel(old.id);
      if (!retired.ok) throw new Error(retired.why === 'sending' ? beingSentNow(old.company).error : retired.error || 'The background application could not be stopped.');
    }
    terminals.remove(String(id));
  });
  // Its job is already Applied: the form was submitted, so the session ends (recorded as submitted, then gone).
  checkedSessions.handle('sessionSubmitted', (_, url) => (DEMO ? null : server.sessionSubmitted(String(url))));
  // Removing a session whose job is still Applying: was it submitted? Notion first; the session goes only if that worked.
  checkedSessions.handle('sessionFinish', async (_, id, said) => {
    const found = terminals.get(String(id));
    return found ? notSentInChrome(found, said) || await notSentHere(found, said) || finish(found) : {ok: true};
  });
  // Sent in their own Chrome: our site hears their answer too (lib/send-owner.js).
  const chromeAnswered = (url, sent) => { if (!DEMO) sendOwnerFor(storage).chromeEnded(url, sent ? 'yes' : 'no'); };
  // "No" to a Send in the person's own Chrome ends the question only: the form may still be open there, so its session stays and the person can send it again (never the app: background-press-events.js openPress). null: any other answer.
  const notSentInChrome = (found, said) => {
    if (found.background || !found.sentAt || said !== 'notSent') return null;
    terminals.noteSent(String(found.id), 0);
    chromeAnswered(found.url, false);
    return {ok: true, submitted: false, kept: true};
  };
  // "No, it wasn't" about a hidden form: the press is settled and the application goes on in its own session, with its answers, by the person's Continue (lib/not-sent.js); the job's stage stays as it is.
  // Why (A325, 24 Dec 2026): it ended the session as `Cancel` does. A "No" to the question Cancel asks still ends it (finish). null: any other answer. A failed save leaves the question.
  const notSentHere = async (found, said) => {
    if (said !== 'notSent' || !pressedUnsure(found.background)) return null;
    if (!await background().notSent(found.url, {keeps: true})) return {ok: false, error: 'It could not be saved.'};
    leaveOut(storage, found.url);
    appLog('apply', 'said not sent: the session goes on', {session: String(found.id)});
    return {ok: true, submitted: false, kept: true};
  };
  // The one question "Did you submit the application?" and what its answer does. A hidden application is asked only after a press without a confirmation.
  // `said` 'notSent': the person pressed "It was not sent", so nothing is asked (owner, 13 Dec 2026: "Yes, remove it (Recommended)"). A wrong press is put right on Jobs, in the row's menu: Mark applied; after "It was sent", "This wasn't submitted" and then "Not submitted".
  async function finish(found) {
    const id = found.id, unsure = pressedUnsure(found.background);
    if (found.background && !unsure) return {ok: false, error: 'Open the same form to review it. Jobadabra marks it Applied only when the site confirms submission.'};
    const {message, detail, buttons} = (unsure ? quitDialog.wasSent : quitDialog.submitted)(found.company);
    const {response} = await dialog.showMessageBox(getWindow() && !getWindow().isDestroyed() ? getWindow() : undefined,
      {popup: unsure ? 'was-it-sent' : 'did-you-submit', type: 'none', icon: nativeImage.createFromPath(path.join(here, 'assets', 'icon.png')), buttons, defaultId: 0, cancelId: 2, message, detail});
    if (response === 2) return {ok: false, cancelled: true};
    const result = DEMO ? {ok: true} : response === 0 ? await pipeline.setStatus(storage, found.url, 'applied', {by: 'you'}) : await pipeline.unapply(storage, found.url, {by: 'you'});
    if (result.ok) terminals.setOutcome(String(id), response === 0 ? 'submitted' : 'not submitted');  // its statistics, before it goes
    if (!result.ok) return {ok: false, error: result.error || 'It could not be saved.'};
    if (unsure && response === 1 && !DEMO) { await background().notSent(found.url); leaveOut(storage, found.url); }   // after the stage: if that write fails the job stays held, never half open
    chromeAnswered(found.url, response === 0);
    terminals.remove(String(id));
    return {ok: true, submitted: response === 0};
  }
  // At start: sessions left open (the app closed, or was killed) whose jobs are still Applying. They are all kept, with no
  // question: a session's state is preserved, so it waits in Application sessions (Resume Claude) and the job's own
  // "I submitted it" / Cancel handle the rest. `kept` counts the ones whose form is still open in Chrome (for the toast).
  checkedSessions.handle('sessionsLeftOpen', async (_, ids) => {
    const all = (Array.isArray(ids) ? ids : []).map(id => terminals.get(String(id))).filter(Boolean);
    // What is open comes from the extension's report first (every browser it runs in), with Chrome's own scripting
    // added when it can see anything: a stray background Chrome made that scripting list empty, and sessions whose
    // forms were open looked closed (1 Oct 2026).
    const open = DEMO ? new Set() : sessionsNamedIn(all, server.openTabs());
    terminals.markAsked(all.map(session => session.id));
    return {choice: 'keep', kept: open.size};
  });
}
