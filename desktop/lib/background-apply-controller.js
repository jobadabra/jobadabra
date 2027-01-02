// Bridge canonical background state, the actual extension and its owned browser; every submit command is a persisted one-shot reservation.
import {afterWord} from './after-send.js';
import {createEndedRuns} from './background-ended.js';
import {createStartChecks} from './start-checks.js';
import {createOutcome} from './background-outcome.js';
import {activityText, activityHandoff} from '../i18n/activity-notices.js';
import {employerOf, namedNotice} from './fill-notice.js';   // Why (A115, owner's QA; A172): every check notice names whose it is: the job could not be told apart, and the site's check now says the employer only (owner, 0.9.93)
import {createAnnounce} from './background-announce.js';
import {t as serverText} from '../i18n/server-notices.js';
import {randomUUID} from 'node:crypto';
import {backgroundWaitNow, onBackgroundWaitMove} from './background-apply-clock.js';
import {createBackgroundApplyStore} from './background-apply-store.js';
import {createBackgroundBrowser} from './background-browser.js';
import {createTriageReader, logAddress} from './triage-reader.js';
import {applyOf, AUTO_DEFAULTS} from '../renderer/apply-settings-model.js';
import {pressedUnsure} from '../renderer/ready-groups.js';
import * as terminalsDefault from './terminals.js';
import {sessionTabUrl} from './session-tab.js';
import {answeringNow} from './ext-http-timing.js';
import {FILL_HANDOVER, createBrowserHealth, createFillWatch, createHeldWatch} from './browser-unanswered.js';
import {createFillProgress} from './fill-progress.js';
import {keptFormsFor} from './kept-forms.js'; import {changedFactsFor} from './changed-facts.js'; import {answerSaved} from './saved-answers.js';
import {createFormKeeper} from './kept-forms-keeper.js';
import {reportProblem} from './problem-report.js';
import {sendRefused} from './state-checks.js';
import {createBackgroundReads} from './background-reads.js';
import {MAX_BACKGROUND_SESSIONS, roomRefusal} from './background-slots.js';
import {extensionToken} from './server-env.js';
import {notify as notifyDefault, hiddenStopAsked, setServedCopyGone, tellWindow} from './server-hooks.js';
import {log as appLog} from './log.js';
import {appliedMessageFor} from './applied-message.js';
import {judgedWhileHeld} from './named-refusal.js';
import {createCloudSide} from './background-apply-cloud.js';
import {cloudAutoOf} from './cloud-auto.js';
import {waitingMessageFor} from './waiting-message.js';
import * as journal from './session-journal.js';
import {easyApplyBatch, wallReason} from './easy-apply-batch.js';
import {createCheckFlow} from './check-resume.js';
import {createExtensionNews} from './background-news.js';
import {storeRoute} from './continue-report.js';
import {isUnreadable, NOT_STARTED, reportStanding, UNREAD} from './run-unreadable.js';
import {createEnqueue} from './background-enqueue.js'; import {createAiHold} from './ai-hold.js';
import {stopBackground} from './background-stop.js';
import {refillMode} from './refill-mode.js';
import {comesBack, lookedAt} from './background-continue.js';
import {batchSettings, decisionForPoll, dueAtOf, formSignature, sendHolds} from './background-apply-batch.js'; import {sendHold} from './notion-sent-look.js';
import {BROWSER_MISSING, HANDOFF, NOTICES, refusedFor, stateWords, heldWords} from './background-apply-words.js';
export {watchStalled} from './background-apply-batch.js';   // its old home: background-handlers.js and the wiring test import it from here
const instances = new WeakMap(), READ_NEWS = new Set(['triage-step', 'triage-read']);
/** Return this app profile's single serialized controller; settings and store are rechecked for each proposed submit. */
const APP_STARTED = Date.now() - process.uptime() * 1000;   // when this run of the app began
// Why (#5118): polling rebuilds the form state while the separate Applied write may already have failed.
const receiptWriteFailed = (background, state) => state === 'receipt_confirmed' && background?.receiptWriteFailed === true;
const REOPENED_AT_ONCE = 2;   // reopened forms filling side by side, and one more place for the form the person is at: more at once made every one slow (27, 21 Dec 2026: 7 at once, the person's ready after 4.5 min)
const STALL_MS = 3 * 60000;   // a press with no receipt this long after it was sent is handed to the person (sweepStalled)
export function backgroundApplyFor(storage) {
  if (!instances.has(storage)) instances.set(storage, createBackgroundApplyController(storage));
  return instances.get(storage);
}
/** Whether a site check stands at Ready, by the judge's read or the page's own; written with who saw it (A221: no line said which of the two had). */
function checkAtReady(log, session, judge, page) {
  if (!judge && !page) return false;
  log('apply', 'a site check was reported at Ready', {session, by: judge && page ? 'both' : judge ? 'judge' : 'page'});
  return true;
}
/** Create the controller with injectable store/browser boundaries for deterministic fictional browser proofs; no alternative filler exists here. */
export function createBackgroundApplyController(storage, {store = null, browser = null, terminals = terminalsDefault,
  config = () => applyOf(storage.settings()), now = backgroundWaitNow, uuid = randomUUID, stop = hiddenStopAsked, notify = (...args) => notifyDefault(...args),   // Why (2026-10-28, bot review #2324; 31 Oct 2026, owner; 19 Dec 2026): `stop` is the hidden browser's own, so a Stop another browser still has to hear never ends a job started since; read the late-wired notifier live; share the gated wait clock with the store so moving it wakes the same due job
 waiting = null,   // the waiting-application message sender, injectable for tests (lib/waiting-message.js)
 applied = null,   // the applied-application mail sender, injectable for tests (lib/applied-message.js)
 log = appLog, started = APP_STARTED,   // `started`: when this run of the app began; a job held before it was cut off by a quit
  // Why (#3519, owner 7 Nov 2026: "it's very slow and doesn't give you live updates"; 8 Nov 2026, "almost no live updates"): each read's step goes to its own app.log line as it starts, and to the Jobs window unless it is the tab that came or the second try (13 Dec 2026: the window has no words for them); where its time went is one line at its end, so the next real run names the step it stopped at, at an address that keeps its query's names, never their values (17 Dec 2026: a job at "/?gh_jid=…" read as the careers home page).
  reader = createTriageReader({answering: answeringNow, onStep: step => { if (!['opened', 'again'].includes(step.step)) tellWindow('triageStep', step); log('apply', 'triage: read step', {url: logAddress(step.url), step: step.step}); }, onDone: summary => log('apply', 'triage: read finished', summary)}),
  port = Number(process.env.JOBADABRA_PORT || 47111), token = () => extensionToken(storage), readSession = undefined, keeper = null, aiHold = null} = {}) {   // keeper: a test's kept forms (lib/kept-forms-keeper.js)   // readSession: a test's LinkedIn sign-in reader, never the Keychain
  store ||= createBackgroundApplyStore(storage, {stopped: stop, now}); aiHold ||= createAiHold(storage, {now, log});
  // Why (2026-10-28, CI #2324): the controller is created when the apply handlers register, before any background job exists; the browser reads storage.path, so it is built on first use.
  const browserOf = () => (browser ||= createBackgroundBrowser(storage));
  keeper ||= createFormKeeper({kept: keptFormsFor(storage), changed: changedFactsFor(storage), factChanged: () => answerSaved(storage), page: id => browserOf().pageSocket(id), send: (method, params) => browserOf().send(method, params), log, missing: (item, code) => reportProblem({key: item.id, signal: 'state', check: 'kept-missing', code})});
  setServedCopyGone(id => keeper.forget(id));
  const linkedin = easyApplyBatch({storage, send: (method, params) => browserOf().send(method, params), readSession, log, now});
  // Asks the owned worker to poll now (lib/background-browser.js wake), never waited for: that poll is served on the serial turn that may have asked for it. Two unanswered
  // in a row stop the hung browser and start a verified one (lib/browser-unanswered.js); a job it held is retried once there, then handed back.
  const health = createBrowserHealth({wake: () => browserOf().wake?.(), restart: async () => (await serial(async () => ((await browserOf().kill?.()) || !(await browserOf().running?.())) && Boolean(({owner} = await browserOf().start({port, token: token()})).owner))) && restoreOpen(), busy: () => held.busy(), now, log});   // a dead one is only started
  const wakeBrowser = what => { health.wake(what); };
  reader.onReady?.(() => wakeBrowser('triage'));   // a read that can be handed out (lib/triage-reader.js onReady)
  const judgments = new Map(), checks = createCheckFlow({log, route: () => storeRoute(storage.settings?.())});
  const latest = new Map();   // session id -> the background state this controller last wrote or read (cache, stateForPoll)
  let owner = '', pending = Promise.resolve();
  const serial = work => { const value = pending.then(work); pending = value.catch(() => {}); return value; };
  onBackgroundWaitMove(() => serial(async () => {
    if (!owner) ({owner} = await browserOf().start({port, token: token()}));
  }));
  const progress = createFillProgress({now, answering: answeringNow, log: (session, ms) => log('apply', 'longest silence of a fill', {session, seconds: Math.round(ms / 1000)})});
  const AT_WORK = new Set(['preflight', 'filling']);
  const placeFreed = (before, state) => { if (AT_WORK.has(before) && !AT_WORK.has(state) && terminals.list().some(each => each.background?.waitsForSlot && !each.outcome)) wakeBrowser('a free place'); };   // the next form in line opens now
  const takesBack = (item, state) => !!latest.get(item.id)?.unsaved && state.state !== 'receipt_confirmed';   // the site confirmed the Send (outcome): nothing older takes that back
  const cache = (item, state, decision = null, waitsForSlot = false) => {
    const record = terminals.record(item.id);
    if (!record || !state || state.ok === false || takesBack(item, state)) return;   // a store refusal is not a state: the next poll reads the store again (review of [ap] 6/7)
    latest.set(item.id, state);
    checks.seen(item.id, state);
    if (!state.unsaved) keeper.settle(item.id, state);   // an ended job's kept form goes with it
    const previous = record.background?.waitDecision, before = record.background?.state;
    const verdict = previous?.reason === 'authorized' ? previous : decision || previous;
    const testClock = process.env.JOBADABRA_E2E === '1' ? {waitClockOffset: now() - Date.now(), ...(verdict ? {waitDecision: verdict} : {})} : {};
    record.background = {...testClock, ...(record.background?.server ? {server: record.background.server} : {}), ...(record.background?.ownBrowser ? {ownBrowser: record.background.ownBrowser} : {}), mode: state.mode, state: state.state, receiptWriteFailed: receiptWriteFailed(record.background, state.state), submittedAt: state.submittedAt || 0, humanSubmittedAt: state.humanSubmittedAt || 0, reason: state.reason || '', handoffAt: state.handoffAt || 0, stopSource: state.reason === 'stopped' ? state.stopSource || 'unknown' : '', readyAt: state.readyAt || 0,
      dueAt: state.mode === 'auto' && state.readyAt ? state.readyAt + (config().auto?.waitMin ?? AUTO_DEFAULTS.waitMin) * 60000 : 0, manualOverride: !!state.manualOverride, reopeningNeeds: !!state.reopeningNeeds, ...news.card(item.id, state.state), unsurePress: !!state.unsurePress, refusedAt: state.refusedAt || 0, afterMissing: state.afterMissing || [], restored: !!state.restoredAt || (!!state.resumedAt && !!keeper.has?.(item.id, item.url)), pressed: state.reopenedBy === 'person', kept: !!keeper.has?.(item.id, item.url), fileLeft: state.manualOverride || state.state === 'ready_for_review' ? keeper.fileLeft?.(item.id) || '' : '', readyToSendAt: state.readyToSendAt || 0, ...sendHolds(state, sendHold(storage)), runAt: Math.max(state.resumedAt || 0, state.restoredAt || 0), ...(refillMode(state).mode === 'auto' ? {refillSends: true} : {}), ...(state.check ? {check: state.check} : {}), ...(state.held ? {held: state.held} : {}), ...(state.reason === 'submission_outcome_unknown' ? {afterPress: state.afterPress || ''} : {}), waitsForSlot: state.state === 'queued' && waitsForSlot};   // waitsForSlot: "Queued" only behind full slots (owner's 0.9.72 test, via 27)
    const words = stateWords(record.background);
    if (state.state !== before) { progress.sign(item.id); held.sign(item.id); }
    placeFreed(before, state.state);
    if (state.state !== before) journal.note(item.id, journal.backgroundStep(state.state, words));   // the live step log: each new state once (lib/session-journal.js)
    terminals.report(item.id, {event: 'note', message: words});
  };
  // A run that cannot be read (lib/run-unreadable.js): its row says so and offers Cancel. On the row only, nothing is written: the next poll reads the store again, and a run it can read goes on from there.
  const unread = item => {
    const record = terminals.record(item.id);
    if (!record || record.background?.reason === UNREAD) return;
    record.background = {mode: 'fill', ...record.background, state: 'needs_user_handoff', reason: UNREAD, handoffAt: now(), waitsForSlot: false, manualOverride: false};
    terminals.report(item.id, {event: 'note', message: stateWords(record.background)});
  };
  const seen = (item, error) => { if (isUnreadable(error)) unread(item); return null; };   // a failed store read -> null, and an unreadable run is shown
  // A run enrolled in a batch: its live step log begins (a session the store kept from an earlier run keeps its log), then its first state.
  const begin = (item, state) => {
    if (!journal.journalOf(item.id).length) journal.start(item.id, state.mode);
    cache(item, state);
  };
  // The person who is away: the app's own notification is not enough, so the chosen e-mail and Telegram hear it too (lib/waiting-message.js: one an hour, a burst is one message). It never breaks the hand-over: a failure to queue it is logged.
  const tellAway = (item, note, reason = '', background = null) => {
    try {
      (waiting ||= waitingMessageFor(storage)).add({id: item.id, title: item.title, company: item.company, reason, ...(background ? {background} : {}), note, open: () => { const record = terminals.record(item.id); return !!record && !record.outcome; }});
    } catch (error) { log('apply', 'waiting message not queued', {error: error.message}); }
  };
  const itemFor = session => { const item = terminals.record(String(session || '')); return item?.background ? item : null; };
  // Why (14 Dec 2026, a user: "it spams my notifications with messages like 'Review and submit this application yourself'"): the extension reports a page that is already the person's at each of its changes, and their own Review, Open and
  // Cancel come here too. Only the moment a form becomes theirs is news. Guard: test/unit/main/background-apply-told-once.test.js.
  const isTheirs = item => (latest.get(item.id) || item.background)?.manualOverride === true;
  // The filled form waits for the person's Submit: said when it becomes so, not at each judgment of the same page (`before`: its state until now).
  const tellFilled = (item, before) => { if (before !== 'ready_for_review') notify(serverText('serverNotice.readyTitle', {employer: employerOf(item)}), '', {view: 'sessions', session: item.id}, 'warn', {step: serverText('serverNotice.stepReview')}); };
  const {announce, announceNew} = createAnnounce(notify);
  const keepStopped = item => { void keeper.snap?.(item, {handed: true})?.then(() => cache(item, latest.get(item.id))); };   // The Stop lands first, then its page is read; the state by then is kept, so a Continue stands and a Cancel still deletes the copy.
  async function markManual(item, reason, prepare, by = item.stuck === 'stopped' ? item.stopSource : '', afterPress = '', readAt = 0, missing = [], press = 0) {
    const known = isTheirs(item);
    const state = await store.handoff(item.url, item.id, owner, reason, prepare, reason === 'stopped' ? by || 'unknown' : '', afterPress, readAt, missing, press);
    if (state.ok === false) return state;
    // Why (20 Dec 2026, a captcha in a real run; 21 Dec 2026, seen live, A58: 4 of 5 answers lost after 'no_progress'): only a judged step was kept, so a form handed over between two steps came back empty. Its page is read now, whatever the reason: a quit or a dead browser may leave no later moment. A Stop answers first and is read after.
    if (reason === 'stopped') keepStopped(item); else if (keeper.outlives?.(reason)) await keeper.snap?.(item, {byPerson: known, handed: true});   // at the hand-over itself nothing is theirs yet
    cloudAutoOf(storage)?.stopFor(item.id);   // the person's Stop or Cancel reaches the cloud too: it stops that job (cs 4/4). Asked of the persisted list, not of this run's cache: after a restart nothing is cached
    cache(item, state);
    const refused = sendRefused(state);   // a Send the page did not take, read within a minute of the press (lib/state-checks.js): the evidence of what the press did
    if (refused) reportProblem({key: item.id, signal: 'state', check: 'send-refused', code: refused});
    if (known) return state;
    log('apply', 'background application handed to the person', {session: item.id, mode: state.mode, reason, ...(state.afterPress ? {afterPress: state.afterPress} : {})});   // afterPress (form | moved): how often a Send ends on each, in the app log beside the judge's own line (A63/A65)
    if (!announce(item, reason, state)) return state;
    const note = NOTICES[reason] || 'Review and submit this application yourself.';
    tellAway(item, note, reason, {...state, codeAsked: item.background.codeAsked});
    return state;
  }
  const {dropFinished, releaseEnded} = createEndedRuns({terminals, latest, browserOf, store, log});   // ended runs leave the list (lib/background-ended.js)
  /**
   * Queues a batch in the hidden browser. `mode` is 'fill' or 'auto'. `batch` ({autoConfirmedAt}) is the call's own pick from Apply to jobs: the batch runs in `mode` with the Full-automation
   * confirmation given in THIS call; without it the batch follows the saved Apply mode and its saved confirmation. Invariant: a batch's mode and its confirmation come from the call, never from a past save;
   * every queued item keeps them (store.queue), so a later batch or a Settings change never moves a running one. `eligibility` is the normalized setting snapshot captured before selection and drafting; queued items keep that choice even if Settings changes while kits are drafted.
   * Why (7 Nov 2026, owner, #3363: "We don't want to change the settings from the Apply to jobs"; "The batch should continue with the setting it was set once the batch has been started"): a pick in the dialog
   * is that batch's mode only, never Settings'; the person's way to stop a running batch is Stop or Cancel all.
   */
  const {enqueue, queueing} = createEnqueue({serial, config, browserOf, fullFor: jobs => fullFor(jobs), store, terminals, dropFinished, begin, uuid, log, forget: id => latest.delete(id), unread: row => unread(row),
    startBrowser: async () => { ({owner} = await browserOf().start({port, token: token()})); }, wake: () => wakeBrowser('queued jobs')});
  /**
   * Whether `jobs` in `mode` (with `batch`, as enqueue takes them) could be queued now: {ok: true}, or the very refusal enqueue would answer (no Full automation confirmation, no browser), each job 'not-started'.
   * Why (7 Nov 2026, spec 2026-11-07-full-automation-check-first): a Full automation batch is held for its form check first; a batch that could never queue is refused before the check, not after it. Full slots too (18 Dec 2026).
   */
  async function canQueue(mode, batch = null, jobs = []) {
    const {error} = batchSettings(config(), mode, batch);
    if (error) return refusedFor(jobs, error);
    if (!browserOf().ready()) return refusedFor(jobs, BROWSER_MISSING, {code: 'BACKGROUND_BROWSER_MISSING'});
    const full = await fullFor(jobs); return full ? refusedFor(jobs, full, {code: 'no-room'}) : {ok: true};
  }
  // The slots are for forms holding a page in the hidden browser (lib/background-slots.js): a handed-over form whose page is closed keeps its row, not a slot.
  const fullFor = jobs => roomRefusal({open: terminals.list().filter(item => item.background && !item.outcome), stateOf: item => latest.get(item.id)?.state || item.background?.state, pagesOf: browserOf().sessionsWithPage, jobs, isOpen: job => !!terminals.byUrl(job.url)});
  // A stopped or changed-mode job is handed over before any command is collected; a missing record skips only its own session.
  async function stateForPoll(item) {
    // Why (5 Nov 2026, [ap] 6/7, measured: 2 store subprocesses of ~80 ms per open job on every poll, 1,508 in 30 min): this controller is the state's one writer and
    // keeps what it last wrote (cache); the store is read once per job after an app start, by the start-up look when it was just there (`known`, 24 Dec 2026: read again, 9 rows held back the first form for 12 s). Every store verdict (claim, reserve…) still reads the store itself, so a job
    // in preflight still costs its claim each poll; one filling, ready or waiting costs nothing.
    let state = latest.get(item.id);
    if (!state) state = await store.read(item.url, {known: true}).catch(error => seen(item, error));
    if (!state || state.ok === false || state.session !== item.id) return null;   // a refusal or another run's state is never kept: the next poll reads again
    latest.set(item.id, state);
    if (!state.manualOverride && (stop() || item.stuck === 'stopped')) state = await markManual(item, 'stopped');
    // Why (7 Nov 2026, owner, #3363: "The batch should continue with the setting it was set once the batch has been started"): a Settings change mid-batch no longer hands items over ('mode_changed' was here):
    // each item keeps the mode and confirmation its batch started with (store.queue), and a change applies to the next batch. Stop and Cancel all still end a batch.
    const current = config();
    return state.ok === false ? null : {state, current};
  }
  const isReopened = state => state.restoredAt > 0 || state.resumedAt > 0;
  // Collect launches (every queued job, up to MAX_BACKGROUND_SESSIONS filling at once), due rechecks and permanent handoffs without ever reissuing a reserved press.
  function commandsForPoll(item, found, commands, via) {
    if (!found) return;
    const {state} = found;
    const dueAt = dueAtOf(state, found.current);
    const decision = decisionForPoll(state, dueAt, via, now());
    if (HANDOFF.has(state.state)) { commands.handoffs.push({session: item.id, reason: state.reason, reveal: state.reason !== 'captcha_preflight'}); cache(item, state, decision); return; }   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
    if (state.state === 'submitting') return;
    if (state.state === 'waiting_to_submit' && now() >= dueAt) commands.checks.push({session: item.id});
    const turns = state.state === 'queued' && isReopened(state), theirs = turns && !!store.isFront?.(item.url);
    const noTurn = turns && (commands.reopened > REOPENED_AT_ONCE || !theirs && commands.others >= REOPENED_AT_ONCE);   // the last place is the person's: opening one form after another never brings all of them back at once
    const full = state.state === 'queued' && (aiHold.holds(() => wakeBrowser('the AI is back')) || commands.active >= MAX_BACKGROUND_SESSIONS || noTurn), claimable = state.state === 'preflight' || (state.state === 'queued' && !full);
    if (!claimable || reader.busy()) { cache(item, state, decision, full); return; }
    if (turns) { commands.reopened++; if (!theirs) commands.others++; }
    if (state.state === 'queued') commands.active++;   // its place is taken here, in the list's order, before any store call: claims side by side never pass the limit. A failed claim's place is free at the next poll, which counts again
    commands.claims.push({item, state, decision});
  }
  // The person's Stop or Cancel that came while the claims were out: its own turn follows this poll, so the form is not handed to the browser first.
  const stopAsked = ({id}) => { const record = terminals.record(id); return stop() || !!record && (!!record.outcome || !!record.cancelling || record.stuck === 'stopped'); };
  // Why (21 Dec 2026, seen live by fa): two reopened forms stood at "queued" for minutes, their claims refused at every poll with no trace. Said once per form and reason, as a poll comes every few seconds.
  const refusals = new Map();   // session -> the reason last said
  const tellClaim = (session, {ok, why = 'unknown'}) => {
    if (ok) { refusals.delete(session); return; }
    if (refusals.get(session) !== why) log('apply', 'a background form was not handed to the browser', {session, why});
    refusals.set(session, why);
  };
  // Why (21 Dec 2026, A57, the owner's 5-job batch): each claim is 3 store calls and they ran one job after another, 39 s in which no form opened. Side by side the store still runs 3 calls at a time.
  // One answer for all of them (fa, 21 Dec 2026): a job claimed but handed out by a later poll would lose its `restored` mark (keeper.launch reads the state it was claimed from).
  async function claimAll(claims) {
    const at = now(), claimed = await Promise.all(claims.map(each => alone(each.item, () => store.claim(each.item.url, each.item.id, owner, at)))), jobs = [];
    for (const [i, {item, state, decision}] of claims.entries()) {
      const claim = claimed[i];
      if (!claim) continue;   // its store call threw: skipped this poll, read again at the next
      tellClaim(item.id, claim);
      cache(item, claim.ok ? claim.state : state, decision);
      if (claim.ok && !stopAsked(item)) jobs.push([item, await alone(item, () => keeper.launch({session: item.id, url: sessionTabUrl(item.url, item.id), mode: claim.state.mode}, claim.state, state.state))]);
    }
    return jobs.filter(([item, job]) => job && !stopAsked(item)).map(([, job]) => job);
  }
  // One job's store failure (its Application record gone, an engine error) skips only that job this poll, and its kept state is dropped so the next poll reads the
  // store again. Why (5 Nov 2026, review of [ap] 6/7): with every job claimed from the kept state, one bad record rejected the whole poll: no launch, hand-off or due check for the others.
  const alone = async (item, work) => {
    try { return await work(); } catch (error) {
      latest.delete(item.id);
      if (isUnreadable(error)) return seen(item, error);   // said once, by the store
      log('apply', 'one background application skipped this poll', {session: item.id, error: String(error?.message || error)});
      return null;
    }
  };
  async function poll(givenOwner, via = 'app') {
    if (!owner) ({owner} = await browserOf().start({port, token: token()}));
    if (!givenOwner || givenOwner !== owner) return {ok: false, jobs: [], checks: []};
    await startChecks.some(terminals.list().filter(entry => entry.background && !entry.outcome && heldOpen(entry)));   // a poll before the start-up sweep checks the persisted restart state before it can issue a command
    const open = terminals.list().filter(item => item.background && !item.outcome && !unsaved.has(item.id) && !startChecks.pending(item.id));   // a held job whose hand-over write threw is never continued (Gitar on #2598); the next poll tries again
    const found = await Promise.all(open.map(async item => [item, await alone(item, () => stateForPoll(item))]));   // read side by side, in list order: each touches only its own job (its store chain, its cache entry); 7 in a row took ~21 s a poll
    await linkedin.settle(found, markManual);   // Why (13 Nov 2026, owner: "Today's browser (Recommended)"): before any launch, so a LinkedIn job never opens signed out or while paused
    // Why (5 Nov 2026, owner: "We want to be able to run 10 sessions in parallel, headless, and being very performant"; plan decision 3, "all of a batch, up to 10";
    // replaces #2646's one job at a time): every queued job fills at once, each in its own hidden window (extension/background-session.mjs). A job already claimed
    // (preflight) or past a multi-step form's middle step (filling) counts against the limit, whatever the list order; states are read first.
    const active = found.filter(([, each]) => each && ['preflight', 'filling'].includes(each.state.state)).length;
    const reopenedAtWork = found.filter(([, each]) => each && isReopened(each.state) && AT_WORK.has(each.state.state));
    const commands = {checks: [], handoffs: [], claims: [], active, reopened: reopenedAtWork.length, others: reopenedAtWork.filter(([item]) => !store.isFront?.(item.url)).length};
    for (const [item, each] of found) await alone(item, () => commandsForPoll(item, each, commands, via));
    const {checks, handoffs, claims} = commands, jobs = await claimAll(claims); startChecks.opened(jobs, id => reopened.has(id));
    // Why (2026-10-30, owner: triage read, PR C2a; 21 Dec 2026, A57: jobs being claimed count as opened): a form read never runs beside an application at work: a read waits until none is being opened, filled or sent, and an application waits (at most the read's timeout) for a read that is queued or out (Gitar, #2602).
    jobs.push(...readCommands({filling: jobs.length > 0}));
    return {ok: true, jobs, checks, handoffs, closes: reader.takeEnded().map(session => ({session}))};   // pages of reads Cancel or a timeout ended: the extension closes them (#2624)
  }
  const {readCommands, cannotRead, canRead, triageRead, cancelTriage, readNews} = createBackgroundReads({reader, terminals, latest, browserOf, startBrowser: async () => { ({owner} = await browserOf().start({port, token: token()})); }});
  const unsaved = new Set();   // jobs an earlier run held whose quit hand-over write threw: the poll leaves them out until one saves (Gitar on #2598)
  // Why (21 Dec 2026, owner audit, from 27's branch ny27-sent): a card that looks live (a Stop saved just before the kill), or an unknown outcome whose cached copy lacks the stored press time that the drawer and the Sent row say, is read from the store.
  async function refreshAfterQuit(item) {
    const looksLive = item.background?.state && !item.background.manualOverride, lacksPressTime = pressedUnsure(item.background) && !item.background.submittedAt;
    if (!looksLive && !lacksPressTime) return;
    const found = await store.read(item.url).catch(error => { log('apply', 'could not refresh the restored background application', {session: item.id, error: String(error?.message || error)}); return null; });
    if (found?.session === item.id && (!lacksPressTime || (pressedUnsure(found) && found.submittedAt > 0))) cache(item, found);
  }
  // Hands one background job to the person through the store's interrupted check (`options`: afterMs, quit) with its own words; -> the saved state, or null when it was not handed over.
  async function handOverInterrupted(item, options) {
    let threw = false;
    const restart = options.quit ? {...options, ...(keeper.has(item.id, item.url) ? {kept: true} : {}), ...(item.stuck === 'stopped' ? {wasStopped: true} : {}), ...(updateInterrupted.has(item.id) ? {resumeOnUpdate: true} : {})} : options;
    const state = await store.interrupted(item.url, item.id, restart).catch(error => { threw = true; return seen(item, error); });
    if (options.quit) unsaved[threw ? 'add' : 'delete'](item.id);
    const wasComing = lookedAt(item.id);   // before any new state is told to the window (A292)
    if (state?.state === 'queued') return restored(item, state);
    // Why (19 Dec 2026, ae via coordinator 27): a Stop saved just before the app was killed was missing from the list (saved 1.5 s later), whose card still said Ready. Nothing to hand over on a card that looks live: the store's record wins.
    if (!state) {
      if (options.quit && !threw) await refreshAfterQuit(item);
      if (wasComing) terminals.report(item.id, {event: 'note', message: ''});   // it does not come back after all: the window draws its own state again
      return null;
    }
    cache(item, state);
    const note = NOTICES[state.reason] || NOTICES.submission_outcome_unknown;
    notify(activityText('needsYou'), namedNotice(item, activityHandoff(state.reason, 'outcomeUnknown')), {view: 'sessions', session: item.id}, 'warn');
    tellAway(item, note, state.reason, state);
    log('apply', 'background application cut off handed to the person', {session: item.id, mode: state.mode, reason: state.reason, afterMs: options.afterMs || 0});
    return state;
  }
  // A restart closed this form; it is queued again with any matching answers (lib/kept-forms.js).
  const reopened = new Set();
  function restored(item, state, wakes = true) {
    reopened.add(item.id); cache(item, state); if (wakes) reopenedReady();
    log('apply', 'background application reopened after interruption', {session: item.id, mode: state.mode});
    return null;
  }
  // Each reopened form is asked for as soon as it may open, not when the last one may.
  let asking = false;
  const reopenedReady = () => {
    if (asking) return;
    asking = true;
    serial(async () => { asking = false; if (!owner) ({owner} = await browserOf().start({port, token: token()})); }).then(() => wakeBrowser('reopened forms'), error => log('apply', 'the hidden browser did not start for the reopened forms', {error: String(error?.message || error)}));
  };
  // After the hidden browser restarted under them (lib/browser-unanswered.js): every unfinished form it held is queued again in its own mode (lib/background-continue.js). -> true, for the health check.
  async function restoreOpen() {
    // Side by side: each job's own store chain keeps its steps in order (lib/background-apply-store.js); 7 forms took 56 s one after another (owner's app.log, 18 Dec 2026).
    await Promise.all(terminals.list().filter(comesBack).map(async item => {
      const state = await store.restore(item.url, item.id, {kept: keeper.has(item.id, item.url)}).catch(() => null);
      if (state) restored(item, state);
    }));
    return true;
  }
  /** When the computer goes away (quit, sleep, lock): every form the hidden browser holds is read into its kept form. -> how many were kept. */
  const keepForms = () => keeper.snapAll(terminals.list()), keepEdit = id => keeper.keepEdit(id, itemFor);
  // Hands to the person every background job of `fits` the interrupted check accepts; returns their session ids.
  async function handOverAll(fits, options) {
    const handed = [];
    const items = terminals.list().filter(entry => entry.background && !entry.outcome && fits(entry));   // side by side, as restoreOpen
    (await (options.quit ? startChecks.all(items, {later: item => !!item.background.manualOverride && !comesBack(item)}) : Promise.all(items.map(item => handOverInterrupted(item, options))))).forEach((state, i) => { if (state) handed.push(items[i].id); });
    return handed;
  }
  let updatedStart = false, updateInterrupted = new Set();
  const startChecks = createStartChecks({said: facts => log('apply', 'first form opened again after the start', facts), calls: () => store.calls?.() ?? 0, check: item => handOverInterrupted(item, updatedStart ? {quit: true, updated: true} : {quit: true})});   // Why (7 Nov 2026, review; 21 Dec 2026, one look for both; 24 Dec 2026, its log): a poll can reach a held job before the start-up sweep, so they share this one check, its word "updated" and the one line that says how soon the first form was open again
  /** Mark a version change and its proven interrupted sessions before the poll or startup sweep can run. */
  const markUpdatedStart = (sessions = []) => { updatedStart = true; updateInterrupted = new Set(sessions); };
  const heldBefore = (item, startedBefore = started) => Date.parse(item.startedAt) < startedBefore;   // a job an earlier run of the app held: its quit cut it off
  const heldOpen = item => heldBefore(item) && !item.background?.manualOverride && !reopened.has(item.id);   // one not handed over yet (the cached state, so a poll asks the store only for those)
  /**
   * At start: interrupted presses are handed to the person; unfinished work goes on by itself (lib/background-continue.js), any new press needing a fresh proof and a whole new wait.
   * Why (2026-10-29, owner: "Yes, go" to the crash rule): the hidden browser dies with the app (lib/browser-reaper.js), so no watcher will ever read the site's reply; without this the card said
   * "Submission attempted" for ever. Why (2026-10-29, Gitar on the PR): the sweep waits for the start-up moves, so a press this run started meanwhile is still in flight; only sessions older than this run were cut off by a quit.
   * Why (30 Oct 2026, #2598; 19 Dec 2026, owner: "Yes, always continue (Recommended)"): the wait a quit cut off never presses: the form is filled, judged and waited for again. Returns the session ids it handed over.
   */
  const sweepInterrupted = async (startedBefore = started) => {
    await serial(async () => { keeper.sweep(); });   // kept forms past their days
    return handOverAll(entry => heldBefore(entry, startedBefore) && !reopened.has(entry.id), {quit: true});   // outside the serial turn: a form that may open fills now, beside the look at the others (start-checks.js)
  };
  /**
   * While the app runs: a press with no receipt `afterMs` after it was sent is handed to the person too, because a reply that never arrives (the extension closed, the tab gone) has no other reader.
   * Why (2026-10-29, owner: "Hand-off PR first, then the switch"): the extension's watcher hands off after its own two reads, but with the extension closed nothing runs; this is the app's own timer. 3 minutes
   * is far past the watcher's own 20 seconds of reading (submit-watch.js SUBMIT_WAIT_MS), so a reply it is still reading is never taken from it, and short enough that a lost reply is on your list the same session.
   * Returns the session ids it handed over.
   */
  async function sweepStalled(afterMs = STALL_MS) {
    // Why (13 Dec 2026, live check; 20 Dec 2026, A26): a fill that stands still keeps the form reads and its place in the queue for ever, also when its browser is gone; a late verdict finds a run that was handed over.
    await settleReceipts();
    const handed = await fills.sweep();
    handed.push(...await held.sweep());   // a job held in queued/preflight on a browser that does not answer (lib/browser-unanswered.js)
    const pressed = await handOverAll(entry => entry.background?.state === 'submitting', {afterMs});   // the cached state (set by every store move) spares the store a subprocess per idle session every 30 s (Gitar on #2451)
    if (terminals.list().some(each => each.background?.state === 'queued' && !each.outcome)) aiHold.holds(() => wakeBrowser('the AI is back')); return [...handed, ...pressed];   // the AI hold is looked at without a poll too
  }
  async function judgment(body, answer) {
    const context = body?.background, item = itemFor(context?.session);
    if (item && context?.owner && !owner) ({owner} = await browserOf().start({port, token: token()}));
    if (!item || !owner || context.owner !== owner) return null;
    const state = await store.read(item.url, {known: true});
    if (!state || state.owner !== owner || state.session !== item.id || state.manualOverride) return judgedWhileHeld(state, owner, item.id, answer, formSignature(body.sketch || {}));   // null; A256: a held form judged ready is not dropped
    const proof = uuid(), signature = formSignature(body.sketch || {});
    judgments.set(proof, {session: item.id, answer, signature, page: String(body.sketch?.url || ''), at: now()});   // page: the address the judge saw, for the send gate (lib/submit-proof.js sendAllowedAt)
    for (const [key, value] of judgments) if (now() - value.at > 120000) judgments.delete(key);
    return {proof, signature};
  }
  /** The extension's hand-over (`manual`): the reason it gives, the wall page it met and, for an unknown outcome, what the page was after the press (A63/A65). */
  const markManualFor = (item, payload) => markManual(item, wallReason(String(payload.reason || 'needs_user').slice(0, 80), {url: item.url, page: String(payload.page || '')}), undefined, undefined, afterWord(payload.afterPress), Number(payload.readAt) || 0, payload.missing, Number(payload.press) || 0);
  const news = createExtensionNews({store, checks, log, stopAsked, cache, latest, markManualFor, now, keeper});
  async function handle(payload = {}) {
    if (owner && payload.owner === owner && READ_NEWS.has(payload.action)) return readNews(payload);   // Why (13 Dec 2026): behind a poll of 18-27 s a read's news came too late for its 30 s
    return serial(async () => {
      if (payload.action === 'poll') return poll(payload.owner, 'extension');
      if (!owner && payload.owner) ({owner} = await browserOf().start({port, token: token()}));
      if (!owner || payload.owner !== owner) return {ok: false};
      if (READ_NEWS.has(payload.action)) return readNews(payload);
      const item = itemFor(payload.session);
      if (!item) return {ok: false};
      progress.sign(item.id);
      if (payload.action !== 'ready') return news.other(payload, item, owner);
      const held = news.note(item, payload.typing);
      const judgment = judgments.get(payload.proof);
      if (!judgment || judgment.session !== item.id || now() - judgment.at > 120000) return {ok: false, recheck: true};
      judgments.delete(payload.proof);
      if (stop() || item.stuck === 'stopped') return {ok: true, manual: true, state: await markManual(item, 'stopped')};
      const proof = {...judgment.answer, signature: judgment.signature, page: judgment.page, requiredComplete: payload.requiredComplete === true, held: heldWords(payload.held, judgment.answer),
        factsOnly: payload.factsOnly === true, pageCurrent: payload.pageCurrent === true, safe: payload.safe === true && judgment.answer.confidence >= 0.9};
      if (checkAtReady(log, item.id, proof.botCheck, payload.siteCheck === true)) return {ok: true, manual: true, reason: 'captcha_runtime', state: await markManual(item, 'captcha_runtime')};   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      await keeper.snap(item);   // each judged step (a middle one before the next, the last at Ready) is kept on disk: a restart reopens it filled (lib/kept-forms.js)   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      const known = isTheirs(item);
      if (proof.step === 'middle') {
        const state = await store.checkpoint(item.url, item.id, owner, proof); cache(item, state); announceNew(item, state, known);
        return {ok: state.ok !== false, continue: state.state === 'filling', manual: HANDOFF.has(state.state), reason: state.reason};
      }
      const before = latest.get(item.id)?.state, state = await store.ready(item.url, item.id, owner, proof); cache(item, state); announceNew(item, state, known);
      if (state.mode === 'fill' && state.state === 'ready_for_review') {
        tellFilled(item, before);
        return {ok: true, review: true};
      }
      if (HANDOFF.has(state.state)) return {ok: true, manual: true, reason: state.reason};
      // Why (A176): the person's cursor is still in a field they typed in, so the gate is not asked yet: the job stays as it is and is judged again once they leave it.
      if (held) return {ok: true};
      const theirs = {filesLeft: keeper.filesLeft?.(item.id), notTheirs: keeper.notTheirs?.(item.id) || await keeper.oldFact?.(item.id), uncheckedAnswer: keeper.unchecked?.(item.id)};
      const permit = await store.reserve(item.url, item.id, owner, {...proof, ...theirs}, config());
      keeper.heldSend?.(item.id, permit, theirs);
      const reserved = await store.read(item.url, {known: true});
      announceNew(item, permit, known);
      cache(item, reserved, reserved && {via: 'extension', at: now(), dueAt: reserved.readyAt + (config().auto?.waitMin ?? AUTO_DEFAULTS.waitMin) * 60000, state: reserved.state, reason: permit.submit ? 'authorized' : permit.reason});
      if (permit.submit) log('apply', 'one-shot automatic submit authorized', {session: item.id, attempt: permit.attempt, signature: judgment.signature});
      return {ok: true, ...permit, manual: HANDOFF.has(permit.state)};
    });
  }
  async function reveal(id, label = '', what = '', place = null) {
    return serial(async () => {
      const item = itemFor(id); if (!item) return {ok: false};
      if (!owner) owner = (await browserOf().start({port, token: token(), reuseOnly: true}))?.owner || '';
      if (!owner || (!isTheirs(item) && (what === 'check' || (await markManual(item, 'review_requested')).ok === false))) return {ok: false, unavailable: !owner};   // Why (24 Dec 2026, #5408's journey): an open drawer looks for the site's check by itself; that look made a form the app was filling again the person's (review_requested) and ended the fill. Only a field the person asks for takes it.
      const shown = await browserOf().reveal(id, label, what, place);
      return {ok: shown === true || shown?.ok === true, found: shown?.found ?? null};
    });
  }
  // How a Send ended, from the page's own word (lib/background-outcome.js).
  const {outcome, settleReceipts} = createOutcome({store, latest, cache, itemFor, log, now, owner: async () => { if (!owner) ({owner} = await browserOf().start({port, token: token()})); return owner; }, sent: item => (applied ||= appliedMessageFor(storage)).add({id: item.id, title: item.title, company: item.company, at: now()})});
  async function cancel(id) {
    return serial(async () => {
      if (!owner) ({owner} = await browserOf().start({port, token: token()}));
      const item = itemFor(id); if (!item) return {ok: false};
      const unreadRun = item.background?.reason === UNREAD, ended = await markManual(item, 'cancelled');
      if (ended?.why === 'sending') return {ok: false, why: 'sending', closed: false};   // its tab reads the site's reply
      if (unreadRun && ended?.reason === 'submission_outcome_unknown') return {ok: false, why: 'unsure', closed: false};   // words-ok: our own hand-off reason id. A press of it may have arrived: asked about, not ended
      return {ok: true, closed: await browserOf().closeSession(id)};
    });
  }
  /** The person's "It was not sent" on a pressed job (store.notSent), and its tab closes; `keeps`: the session goes on with its kept form (A325), else that form goes with it. -> whether the job held such a press. Called only by the window's own handlers. */
  const notSent = (url, {keeps = false} = {}) => serial(async () => { const item = terminals.byUrl(url), state = await store.notSent(url); if (state && item?.background) { cache(item, state); if (!keeps) keeper.forget?.(item.id); await browserOf().closeSession(item.id).catch(() => false); } return !!state; });
  /**
   * The person's Stop on one hidden-browser application (the card, ⌘K): handed to them in the store at once. -> the saved state, or null (unknown, already theirs, being sent or sent).
   * Why (5 Nov 2026, review of [ap] 6/7): the Stop was only a mark on the session that the next poll read, and the job's own fill report cleared it first
   * (session-flow.js reported → clearStuck), so the job went on to Ready and, in Full automation, to its press. A job being sent is left alone, as Cancel does.
   */
  // The one guarded hand-over of a hidden run (Stop, a dead end): this item's own run, not already handed over, in a state `allowed` accepts. -> the saved state, or null.
  // kept(id): restoreOpen's own pick, kept form or not: an unfinished form comes back after its browser died (owner, 19 Dec 2026: "Yes, always continue").
  const fills = createFillWatch({terminals, progress, running: () => browserOf().running?.(), check: () => health.check(), revive: () => health.revive(), kept: id => comesBack(itemFor(id)), log, handOver: id => handOverIf(id, state => FILL_HANDOVER.includes(state), 'no_progress')});
  const held = createHeldWatch({now, terminals, past: id => progress.past(id), check: () => health.check(), handOver: id => handOverIf(id, state => ['queued', 'preflight'].includes(state), 'browser_session_unavailable'),
    waits: item => item.background.waitsForSlot || reader.busy(), standing: async id => { const given = await handOverIf(id, state => state === 'queued', NOT_STARTED).catch(() => null); if (given) reportStanding(NOT_STARTED); return given; }});
  const handOverIf = (id, allowed, reason, by) => serial(async () => {
    const item = itemFor(id);
    if (!item) return null;
    const state = latest.get(item.id) || await store.read(item.url).catch(() => null);   // an unreadable store hands nothing over
    if (!state || state.session !== item.id || state.manualOverride || !allowed(state.state)) return null;
    const handed = await markManual(item, reason, undefined, by);
    if (handed?.ok === false) return null;
    wakeBrowser('hand-over');   // the hidden tab hears it from the poll's hand-offs now, not at the 30 s report (hw, 10 Nov 2026)
    return handed;
  });
  const stopOne = (id, by = 'user') => handOverIf(id, state => !['submitting', 'receipt_confirmed'].includes(state), 'stopped', by);   // markManual reads its page after the Stop has landed (keepStopped)
  /** "Fill it again" on a form already handed to the person before any press (store.endHandoff): its run ends as 'stopped', so a new one starts. -> the saved state, or null (nothing to end). */
  const endHandoff = id => serial(async () => { const item = itemFor(id), pages = item ? await browserOf().sessionsWithPage?.([item.id]).catch(() => null) : null;   // pageGone: no tab of it (a browser that does not answer is no proof)
    const state = item ? await store.endHandoff(item.url, item.id, {pageGone: !!pages && !pages.has(item.id)}) : null; if (state) cache(item, state); return state; });
  /** The extension's dead end on a hidden application before its form (the stuck event, lib/session-flow.js stuck) hands the run over as 'no_form', or 'posting_gone'. -> the saved state, or null.
   * Why (8 Nov 2026, owner: "please debug all the applying sessions, find the bugs"): the twin's Lufthansa run said "can't reach the form" and kept "Filling" with Stop. */
  const beforeForm = state => ['queued', 'preflight'].includes(state);
  async function deadEnd(event) {
    // Why (13 Dec 2026, live check): a posting answered 404 came as site_broken (reloads are over then, extension/ladder/site-broken.js), the card said it and the run stood on "Filling" for good.
    if (event?.session && event.why === 'site_broken') return handOverIf(String(event.session), beforeForm, ['gone', 'closed'].includes(event.broken) ? 'posting_gone' : 'no_form');
    if (event?.session && event.why === 'ai_stopped') return aiHold.signedOut() ? handOverIf(String(event.session), state => AT_WORK.has(state), 'ai_stopped') : null;   // the one at work ends at once; a waiting one keeps waiting
    // Only a page with no form and nothing the person must do: an account page is the extension's own hand-off (sign_in_required), and a bot check, an incomplete form or a told outcome keeps its own path (the form judge, extension/background-session.mjs observe) and stays with the person.
    if (!event?.session || event.why !== 'no-form' || event.needs) return null;
    return handOverIf(String(event.session), beforeForm, 'no_form');   // filling: a form was reached, its steps stay the person's
  }
  async function page(id) { const item = itemFor(id); if (item) store.front?.(item.url); return item ? browserOf().pageSocket(id) : null; }   // The live view reads only this hidden session's own tab.
  // The page's own sending button for the app's Submit (the person's press): only while the form judge's ready stands, never after a hand-off. With `press`, the Send itself, held as a press (store.personPress).
  async function submitControl(id, press = null, {seen = false} = {}) {   // `seen`: which button the person's own click is (lib/page-press.js), also on one waiting to send by itself
    const item = itemFor(id); if (!item) return press ? {ok: false, why: 'not_ready'} : ''; if (press) { try { return await store.personPress(item.url, item.id, press); } finally { const state = await store.read(item.url, {known: true}).catch(() => null); if (state) cache(item, state); } }   // cached as pressed, so the 3-minute sweep (sweepStalled) can hand it over (Codex on #4938)
    const state = await store.read(item.url, {known: true});   // only to find the button: this app's own last write (it wrote the Ready); the press re-reads the store (Why, A298 follow-up 24 Dec 2026: ~15 s of a 63 s Send)
    return state?.session === item.id && (state.state === 'ready_for_review' || seen && state.state === 'waiting_to_submit') && !state.manualOverride && typeof state.submitControl === 'string' ? state.submitControl : '';
  }
  /** The person's Submit in Chrome ('submit-pressed'), or the page's refusal of it ('submit-refused'): the store's mark, which holds every automatic send of the job. */
  const personPress = async (type, url, press) => {
    const settled = type === 'submit-refused';
    await (settled ? store.pressRefused : store.pressedInChrome)(url, press);
    log('apply', settled ? 'the page refused the Submit pressed in Chrome' : 'Submit pressed in Chrome: no automatic send of this job', {session: press.session});
  };
  async function handOver(id, read, reason = 'opened_in_browser') {   // reason: also `opened_in_window`, a job moved to the app's own browser (own-browser-jobs.js)
    return serial(async () => {
      if (!owner) ({owner} = await browserOf().start({port, token: token()}));
      const item = itemFor(id); if (!item) return {ok: false};
      const address = await browserOf().pageSocket(id).catch(() => null);
      const handoff = address ? await read(address).catch(() => null) : null;
      const manual = await markManual(item, reason);
      if (manual.ok === false) return {ok: false, why: manual.why || ''};   // not saved: the hidden form stays and nothing opens (A34)
      terminals.saveNow?.(); await browserOf().closeSession(id).catch(() => false);   // written at once: a kill inside the save's wait brought the row back as before the hand-over
      log('apply', 'background application opened in the person\'s browser', {session: item.id, handoff: !!handoff, reason});
      return {ok: true, handoff};
    });
  }
  // cs 4/4 (lib/background-apply-cloud.js): which items the cloud may hold, the move of one, the site's outcome written back.
  const cloud = createCloudSide({store, terminals, serial, cache, itemFor, closeSession: id => browserOf().closeSession(id), notify, tellAway, applied: () => (applied ||= appliedMessageFor(storage)), log, now, ownFile: keeper.ownFile, keeper});
  return {liftLimit: url => store.lift(url), repairSent: () => store.reserveSent(terminals.list()), sentWith: async id => { const item = itemFor(id), state = item && await store.read(item.url); return state?.session === id ? String(state.submitControl || '') : ''; }, continuing: () => reopened.size, continuingOne: () => (reopened.size === 1 ? [...reopened][0] : ''), heldParts: {store, health: () => health.wake('continue'), lastRun: id => latest.get(id) || null, owner: () => owner, browser: browserOf, askAgain: item => store.afterCheck(item.url, item.id, owner, {retry: true}), cache, serial, keeper, first: item => { store.front?.(item.url); wakeBrowser('the form the person is at'); }, reopen: async (item, state) => { restored(item, state, false); terminals.clearStuck?.(item.id); ({owner} = await browserOf().start({port, token: token()})); wakeBrowser('a continued form'); }}, cloud, personPress, enqueue, queueing, canQueue, releaseEnded, markUpdatedStart, handle, judgment, reveal, outcome, moved: id => { progress.sign(id); held.sign(id); }, keepForms, keepEdit, cancel, notSent, stopOne, stopMany: ids => stopBackground(ids, {itemFor, browser: browserOf, stopOne}), endHandoff, deadEnd, page, submitControl, handOver, sweepInterrupted, sweepStalled, canRead, cannotRead, triageRead, cancelTriage};
}
