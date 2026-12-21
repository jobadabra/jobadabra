// Bridge canonical background state, the actual extension and its owned browser; every submit command is a persisted one-shot reservation.
import {createEndedRuns} from './background-ended.js';
import {activityText, activityHandoff} from '../i18n/activity-notices.js';
import {randomUUID} from 'node:crypto';
import {backgroundWaitNow, onBackgroundWaitMove} from './background-apply-clock.js';
import {createBackgroundApplyStore} from './background-apply-store.js';
import {createBackgroundBrowser} from './background-browser.js';
import {createTriageReader, logAddress} from './triage-reader.js';
import {applyOf, AUTO_DEFAULTS} from '../renderer/apply-settings-model.js';
import * as terminalsDefault from './terminals.js';
import {sessionTabUrl} from './session-tab.js';
import {answeringNow} from './ext-http-timing.js';
import {FILL_HANDOVER, createBrowserHealth, createFillWatch, createHeldWatch, loggedHandBack} from './browser-unanswered.js';
import {createFillProgress} from './fill-progress.js';
import {keptFormsFor} from './kept-forms.js';
import {createFormKeeper} from './kept-forms-keeper.js';
import {MAX_BACKGROUND_SESSIONS, WITH_PERSON, roomRefusal} from './background-slots.js';
import {extensionToken} from './server-env.js';
import {notify as notifyDefault, hiddenStopAsked, tellWindow} from './server-hooks.js';
import {log as appLog} from './log.js';
import {appliedMessageFor} from './applied-message.js';
import {createCloudSide} from './background-apply-cloud.js';
import {cloudAutoOf} from './cloud-auto.js';
import {waitingMessageFor} from './waiting-message.js';
import * as journal from './session-journal.js';
import {easyApplyBatch, wallReason} from './easy-apply-batch.js';
import {stopBackground} from './background-stop.js';
import {mayContinue} from './background-continue.js';
import {batchSettings, decisionForPoll, dueAtOf, chosenWith, formSignature} from './background-apply-batch.js';
import {BROWSER_MISSING, HANDOFF, HELD, NOTICES, OUTCOME_STATUS, OWN_STEPS, SKIPS, nothingStarted, refusedFor, skippedWords, stateWords, heldWords} from './background-apply-words.js';
export {watchStalled} from './background-apply-batch.js';   // its old home: background-handlers.js and the wiring test import it from here
const instances = new WeakMap(), READ_NEWS = new Set(['triage-step', 'triage-read']);
/** Return this app profile's single serialized controller; settings and store are rechecked for each proposed submit. */
const APP_STARTED = Date.now() - process.uptime() * 1000;   // when this run of the app began
const STALL_MS = 3 * 60000;   // a press with no receipt this long after it was sent is handed to the person (sweepStalled)
export function backgroundApplyFor(storage) {
  if (!instances.has(storage)) instances.set(storage, createBackgroundApplyController(storage));
  return instances.get(storage);
}
/** Create the controller with injectable store/browser boundaries for deterministic fictional browser proofs; no alternative filler exists here. */
export function createBackgroundApplyController(storage, {store = null, browser = null, terminals = terminalsDefault,
  config = () => applyOf(storage.settings()), now = backgroundWaitNow, uuid = randomUUID, stop = hiddenStopAsked, notify = (...args) => notifyDefault(...args),   // Why (2026-10-28, bot review #2324; 31 Oct 2026, owner; 19 Dec 2026): `stop` is the hidden browser's own, so a Stop another browser still has to hear never ends a job started since; read the late-wired notifier live; share the gated wait clock with the store so moving it wakes the same due job
 waiting = null,   // the waiting-application message sender, injectable for tests (lib/waiting-message.js)
 applied = null,   // the applied-application mail sender, injectable for tests (lib/applied-message.js)
 log = appLog, started = APP_STARTED,   // `started`: when this run of the app began; a job held before it was cut off by a quit
  // Why (#3519, owner 7 Nov 2026: "it's very slow and doesn't give you live updates"; 8 Nov 2026, "almost no live updates"): each read's step goes to its own app.log line as it starts, and to the Jobs window unless it is the tab that came or the second try (13 Dec 2026: the window has no words for them); where its time went is one line at its end, so the next real run names the step it stopped at, at an address that keeps its query's names, never their values (17 Dec 2026: a job at "/?gh_jid=…" read as the careers home page).
  reader = createTriageReader({answering: answeringNow, onStep: step => { if (!['opened', 'again'].includes(step.step)) tellWindow('triageStep', step); log('apply', 'triage: read step', {url: logAddress(step.url), step: step.step}); }, onDone: summary => log('apply', 'triage: read finished', summary)}),
  port = Number(process.env.JOBADABRA_PORT || 47111), token = () => extensionToken(storage), readSession = undefined, keeper = null} = {}) {   // keeper: a test's kept forms (lib/kept-forms-keeper.js)   // readSession: a test's LinkedIn sign-in reader, never the Keychain
  store ||= createBackgroundApplyStore(storage, {stopped: stop, now});
  // Why (2026-10-28, CI #2324): the controller is created when the apply handlers register, before any background job exists; the browser reads storage.path, so it is built on first use.
  const browserOf = () => (browser ||= createBackgroundBrowser(storage));
  keeper ||= createFormKeeper({kept: keptFormsFor(storage), page: id => browserOf().pageSocket(id), send: (method, params) => browserOf().send(method, params), log});
  const linkedin = easyApplyBatch({storage, send: (method, params) => browserOf().send(method, params), readSession, log, now});
  // Asks the owned worker to poll now (lib/background-browser.js wake), never waited for: that poll is served on the serial turn that may have asked for it. Two unanswered
  // in a row stop the hung browser and start a verified one (lib/browser-unanswered.js); a job it held is retried once there, then handed back.
  const health = createBrowserHealth({wake: () => browserOf().wake?.(), restart: async () => (await serial(async () => ((await browserOf().kill?.()) || !(await browserOf().running?.())) && Boolean(({owner} = await browserOf().start({port, token: token()})).owner))) && restoreOpen(), busy: () => held.busy(), now, log});   // a dead one is only started
  const wakeBrowser = what => { health.wake(what); };
  reader.onReady?.(() => wakeBrowser('triage'));   // a read that can be handed out (lib/triage-reader.js onReady)
  const judgments = new Map();
  const latest = new Map();   // session id -> the background state this controller last wrote or read (cache, stateForPoll)
  let owner = '', pending = Promise.resolve();
  const serial = work => { const value = pending.then(work); pending = value.catch(() => {}); return value; };
  onBackgroundWaitMove(() => serial(async () => {
    if (!owner) ({owner} = await browserOf().start({port, token: token()}));
  }));
  const progress = createFillProgress({now, answering: answeringNow, log: (session, ms) => log('apply', 'longest silence of a fill', {session, seconds: Math.round(ms / 1000)})});
  const cache = (item, state, decision = null, waitsForSlot = false) => {
    const record = terminals.record(item.id);
    if (!record || !state || state.ok === false) return;   // a store refusal is not a state: the next poll reads the store again (review of [ap] 6/7)
    latest.set(item.id, state);
    keeper.settle(item.id, state);   // an ended job's kept form goes with it
    const previous = record.background?.waitDecision, before = record.background?.state;
    const verdict = previous?.reason === 'authorized' ? previous : decision || previous;
    const testClock = process.env.JOBADABRA_E2E === '1' ? {waitClockOffset: now() - Date.now(), ...(verdict ? {waitDecision: verdict} : {})} : {};
    record.background = {...testClock, mode: state.mode, state: state.state, reason: state.reason || '', handoffAt: state.handoffAt || 0, stopSource: state.reason === 'stopped' ? state.stopSource || 'unknown' : '', readyAt: state.readyAt || 0,
      dueAt: state.mode === 'auto' && state.readyAt ? state.readyAt + (config().auto?.waitMin ?? AUTO_DEFAULTS.waitMin) * 60000 : 0, manualOverride: !!state.manualOverride, restored: !!state.restoredAt || (!!state.resumedAt && !!keeper.has?.(item.id, item.url)), pressed: state.reopenedBy === 'person', kept: !!keeper.has?.(item.id, item.url), fileLeft: state.manualOverride || state.state === 'ready_for_review' ? keeper.fileLeft?.(item.id) || '' : '', readyToSendAt: state.readyToSendAt || 0, ...(state.held ? {held: state.held} : {}), waitsForSlot: state.state === 'queued' && waitsForSlot};   // waitsForSlot: "Queued" only behind full slots (owner's 0.9.72 test, via 27)
    const words = stateWords(state);
    if (state.state !== before) { progress.sign(item.id); held.sign(item.id); }
    if (state.state !== before) journal.note(item.id, journal.backgroundStep(state.state, words));   // the live step log: each new state once (lib/session-journal.js)
    terminals.report(item.id, {event: 'note', message: words});
  };
  // A run enrolled in a batch: its live step log begins (a session the store kept from an earlier run keeps its log), then its first state.
  const begin = (item, state) => {
    if (!journal.journalOf(item.id).length) journal.start(item.id, state.mode);
    cache(item, state);
  };
  // The person who is away: the app's own notification is not enough, so the chosen e-mail and Telegram hear it too (lib/waiting-message.js: one an hour, a burst is one message).
  // It never breaks the hand-over: a failure to queue it is logged.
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
  const tellFilled = (item, before) => { if (before !== 'ready_for_review') notify(activityText('readyTitle'), activityText('readyBody'), {view: 'sessions', session: item.id}, 'warn'); };
  // The Stop lands first, then its page is read; the state by then is kept, so a Continue stands and a Cancel still deletes the copy.
  const keepStopped = item => { void keeper.snap?.(item, {handed: true})?.then(() => cache(item, latest.get(item.id))); };
  async function markManual(item, reason, prepare, by = item.stuck === 'stopped' ? item.stopSource : '') {
    const known = isTheirs(item);
    const state = await store.handoff(item.url, item.id, owner, reason, prepare, reason === 'stopped' ? by || 'unknown' : '');
    if (state.ok === false) return state;
    // Why (20 Dec 2026, a captcha in a real run; 21 Dec 2026, seen live, A58: 4 of 5 answers lost after 'no_progress'): only a judged step was kept, so a form handed over between two steps came back empty. Its page is
    // read now, whatever the reason: a quit or a dead browser may leave no later moment. A Stop answers first and is read after.
    if (reason === 'stopped') keepStopped(item); else if (keeper.outlives?.(reason)) await keeper.snap?.(item, {byPerson: known, handed: true});   // at the hand-over itself nothing is theirs yet
    cloudAutoOf(storage)?.stopFor(item.id);   // the person's Stop or Cancel reaches the cloud too: it stops that job (cs 4/4). Asked of the persisted list, not of this run's cache: after a restart nothing is cached
    cache(item, state);
    if (known) return state;
    log('apply', 'background application handed to the person', {session: item.id, mode: state.mode, reason});
    if (OWN_STEPS.has(reason)) return state;
    const note = NOTICES[reason] || 'Review and submit this application yourself.';
    notify(activityText('needsYou'), activityHandoff(reason), {view: 'sessions', session: item.id}, 'warn');
    tellAway(item, note, reason, state);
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
  async function enqueue(jobs, mode, batch = null, eligibility = null) {
    return serial(async () => {
      // Why (7 Nov 2026, #3424, review): a preflight refusal has no queue row; distinguish it from a failed kit so the dialog says the selected job never started; canQueue answers the same through refusedFor (fa, #3564).
      const refused = (error, extra = {}) => refusedFor(jobs, error, extra);
      const configured = batchSettings(config(), mode, batch);
      const {error} = configured;
      if (error) return refused(error);
      const chosen = chosenWith(configured.chosen, eligibility);
      if (!browserOf().ready()) return refused(BROWSER_MISSING, {code: 'BACKGROUND_BROWSER_MISSING'});   // before any store write, so nothing waits on a browser that is not there
      const full = await fullFor(jobs); if (full) return refused(full);
      const enrolled = [], outcomes = [];
      const tally = {skipped: 0, busy: 0, live: 0};
      for (const job of jobs) {
        const old = terminals.byUrl(job.url);
        const details = {url: job.url, title: job.title || '', company: job.company || ''};
        // Why (7 Nov 2026, owner screenshot #3363; #3424): skip an already-open job with its reason and count, keep other jobs starting, and preserve the reason in the batch result.
        if (old && !old.background) { tally.busy++; outcomes.push({...details, status: 'busy', reason: 'This job already has an application session open.'}); continue; }
        // Why (2026-10-28, owner screenshot): a job the store refuses as not eligible (its stage moved on since the list was read) is skipped and said, not a thrown error that reaches the window
        // as an IPC string; the other jobs still start. Any other failure (a write, a wrong mode) stops the batch with its own words.
        let state;
        // A new id each time: the store keeps an old run (its state and session) when that run still holds something for the person, and starts a new run under this id otherwise.
        try { state = await store.queue(job.url, uuid().slice(0, 8), mode, chosen, id => { const item = terminals.record(id); return !!item && !item.outcome; }); } catch (error) {
          const kind = SKIPS[error?.code];   // Gitar on #3409: a live Full automation job is skipped and said like a not-eligible one, never a refusal after earlier jobs of the batch were queued
          const reason = String(error?.message || 'Could not start this application.');
          if (!kind) { outcomes.push({...details, status: 'failed', reason, fault: 'not-saved'}); return {ok: false, error: reason, outcomes}; }
          tally[kind]++; outcomes.push({...details, status: OUTCOME_STATUS[error?.code] || 'skipped', reason}); continue;
        }
        // Why (8 Nov 2026, owner: "Yes, build it (Recommended)"; the twin's GLOCK said "queued" while its run was open in the person's browser): the store returns a run the person
        // holds (opened in their browser, a CAPTCHA, an unknown submit) instead of a new one; it is theirs to finish, never counted as started.
        // Its card stays, or comes back when the person removed it (Gitar on #3612: else the run the store holds has no way back into Sessions).
        if (state.manualOverride) {
          if (old?.id !== state.session) { await dropFinished(old, state); begin(terminals.startForm({id: state.session, url: job.url, title: details.title, company: details.company, location: job.location || '', workMode: job.workMode || ''}), state); }
          tally.busy++; outcomes.push({...details, status: 'busy', reason: HELD[state.reason] || HELD.other}); continue;
        }
        await dropFinished(old, state);
        const item = terminals.startForm({id: state.session, url: job.url, title: job.title || '', company: job.company || '', location: job.location || '', workMode: job.workMode || ''});
        begin(item, state); enrolled.push(item.id); outcomes.push({...details, status: 'started', reason: '', session: item.id});
      }
      if (!enrolled.length) return {ok: false, error: nothingStarted(tally), outcomes};   // nothing queued: no browser starts
      ({owner} = await browserOf().start({port, token: token()}));
      // Why (10 Nov 2026, hw): start() returns at once when the hidden browser already runs, and on a launch it hands the worker its owner after the worker's first report,
      // so a queued job was claimed only by the 30 s tab report: up to 30 s before its form opened. Test: test/unit/main/background-apply-wake.test.js.
      wakeBrowser('queued jobs');
      log('apply', 'queued owned background browser sessions', {mode, sessions: enrolled.length, ...tally});
      return {ok: true, mode, sessions: enrolled, outcomes, message: `${enrolled.length} application${enrolled.length === 1 ? '' : 's'} queued in the background. Review filled forms in Applying.${skippedWords(tally)}`};
    });
  }
  /**
   * Whether `jobs` in `mode` (with `batch`, as enqueue takes them) could be queued now: {ok: true}, or the very refusal enqueue would answer (no Full automation confirmation, no browser), each job 'not-started'.
   * Why (7 Nov 2026, spec 2026-11-07-full-automation-check-first): a Full automation batch is held for its form check first; a batch that could never queue is refused before the check, not after it. Full slots too (18 Dec 2026).
   */
  async function canQueue(mode, batch = null, jobs = []) {
    const {error} = batchSettings(config(), mode, batch);
    if (error) return refusedFor(jobs, error);
    if (!browserOf().ready()) return refusedFor(jobs, BROWSER_MISSING, {code: 'BACKGROUND_BROWSER_MISSING'});
    const full = await fullFor(jobs); return full ? refusedFor(jobs, full) : {ok: true};
  }
  // The slots are for forms holding a page in the hidden browser (lib/background-slots.js): a handed-over form whose page is closed keeps its row, not a slot.
  const fullFor = jobs => roomRefusal({open: terminals.list().filter(item => item.background && !item.outcome), stateOf: item => latest.get(item.id)?.state || item.background?.state, pagesOf: browserOf().sessionsWithPage, jobs, isOpen: job => !!terminals.byUrl(job.url)});
  // A stopped or changed-mode job is handed over before any command is collected; a missing record skips only its own session.
  async function stateForPoll(item) {
    // Why (5 Nov 2026, [ap] 6/7, measured: 2 store subprocesses of ~80 ms per open job on every poll, 1,508 in 30 min): this controller is the state's one writer and
    // keeps what it last wrote (cache); the store is read once per job after an app start. Every store verdict (claim, reserve…) still reads the store itself, so a job
    // in preflight still costs its claim each poll; one filling, ready or waiting costs nothing.
    let state = latest.get(item.id);
    if (!state) state = await store.read(item.url).catch(() => null);
    if (!state || state.ok === false || state.session !== item.id) return null;   // a refusal or another run's state is never kept: the next poll reads again
    latest.set(item.id, state);
    if (!state.manualOverride && (stop() || item.stuck === 'stopped')) state = await markManual(item, 'stopped');
    // Why (7 Nov 2026, owner, #3363: "The batch should continue with the setting it was set once the batch has been started"): a Settings change mid-batch no longer hands items over ('mode_changed' was here):
    // each item keeps the mode and confirmation its batch started with (store.queue), and a change applies to the next batch. Stop and Cancel all still end a batch.
    const current = config();
    return state.ok === false ? null : {state, current};
  }
  // Collect launches (every queued job, up to MAX_BACKGROUND_SESSIONS filling at once), due rechecks and permanent handoffs without ever reissuing a reserved press.
  async function commandsForPoll(item, found, commands, via) {
    if (!found) return;
    let {state} = found;
    const dueAt = dueAtOf(state, found.current);
    const decision = decisionForPoll(state, dueAt, via, now());
    if (HANDOFF.has(state.state)) { commands.handoffs.push({session: item.id, reason: state.reason, reveal: state.reason !== 'captcha_preflight'}); cache(item, state, decision); return; }   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
    if (state.state === 'submitting') return;
    if (state.state === 'waiting_to_submit' && now() >= dueAt) commands.checks.push({session: item.id});
    const full = state.state === 'queued' && commands.active >= MAX_BACKGROUND_SESSIONS, claimable = state.state === 'preflight' || (state.state === 'queued' && !full);
    if (claimable && !reader.busy()) {
      const claim = await store.claim(item.url, item.id, owner);
      if (claim.ok) {
        if (state.state === 'queued') commands.active++;
        commands.filling = true; commands.jobs.push(await keeper.launch({session: item.id, url: sessionTabUrl(item.url, item.id), mode: claim.state.mode}, claim.state, state.state)); state = claim.state;
      }
    }
    cache(item, state, decision, full);
  }
  // One job's store failure (its Application record gone, an engine error) skips only that job this poll, and its kept state is dropped so the next poll reads the
  // store again. Why (5 Nov 2026, review of [ap] 6/7): with every job claimed from the kept state, one bad record rejected the whole poll: no launch, hand-off or due check for the others.
  const alone = async (item, work) => {
    try { return await work(); } catch (error) {
      latest.delete(item.id);
      log('apply', 'one background application skipped this poll', {session: item.id, error: String(error?.message || error)});
      return null;
    }
  };
  async function poll(givenOwner, via = 'app') {
    if (!owner) ({owner} = await browserOf().start({port, token: token()}));
    if (!givenOwner || givenOwner !== owner) return {ok: false, jobs: [], checks: []};
    await handOverAll(heldOpen, {quit: true});   // a poll before the start-up sweep checks the persisted restart state before it can issue a command
    const open = terminals.list().filter(item => item.background && !item.outcome && !unsaved.has(item.id));   // a held job whose hand-over write threw is never continued (Gitar on #2598); the next poll tries again
    const found = await Promise.all(open.map(async item => [item, await alone(item, () => stateForPoll(item))]));   // read side by side, in list order: each touches only its own job (its store chain, its cache entry); 7 in a row took ~21 s a poll
    await linkedin.settle(found, markManual);   // Why (13 Nov 2026, owner: "Today's browser (Recommended)"): before any launch, so a LinkedIn job never opens signed out or while paused
    // Why (5 Nov 2026, owner: "We want to be able to run 10 sessions in parallel, headless, and being very performant"; plan decision 3, "all of a batch, up to 10";
    // replaces #2646's one job at a time): every queued job fills at once, each in its own hidden window (extension/background-session.mjs). A job already claimed
    // (preflight) or past a multi-step form's middle step (filling) counts against the limit, whatever the list order; states are read first.
    const active = found.filter(([, each]) => each && ['preflight', 'filling'].includes(each.state.state)).length;
    const commands = {jobs: [], checks: [], handoffs: [], filling: false, active};
    for (const [item, each] of found) await alone(item, () => commandsForPoll(item, each, commands, via));
    const {jobs, checks, handoffs, filling} = commands;
    // Why (2026-10-30, owner: triage read, PR C2a): a form read never runs beside an application at work: a read waits until none is being opened, filled or sent, and an application waits (at most the read's timeout) for a read that is queued or out (Gitar, #2602).
    jobs.push(...readCommands({filling}));
    return {ok: true, jobs, checks, handoffs, closes: reader.takeEnded().map(session => ({session}))};   // pages of reads Cancel or a timeout ended: the extension closes them (#2624)
  }
  // Why (13 Dec 2026, measured: Apply on 3 jobs quickly stood still for 150 s): a queued application waits for the waiting reads (commandsForPoll), so it must not hold them back too. No new read joins meanwhile (canRead), so it starts right after them.
  const readCommands = ({filling}) => {
    const next = filling || working({queued: false}) ? null : reader.take();
    return next ? [{session: next.id, url: sessionTabUrl(next.url, next.id), mode: 'read'}] : [];
  };
  // Why (13 Dec 2026, owner approved the Ready to send flow: up to 3 filled forms wait for hours while the next run checks new jobs; the same day, the 150 s wait above): an application the app still works on keeps a read
  // out, an unknown state too. One that waits for the person does not: it has its own window and nothing more is done to it (before, any open application did, #2602). One that is only queued (nothing of it is open yet)
  // keeps out a NEW read, never one that already waits: `queued: false` leaves it out (readCommands).
  const working = ({queued = true} = {}) => terminals.list().some(item => {
    const state = latest.get(item.id)?.state || item.background?.state;
    return item.background && !item.outcome && !WITH_PERSON.has(state) && (queued || state !== 'queued');
  });
  /** Why no form can be read now: 'noBrowser' (not downloaded yet) or 'busy' (an application is being filled or sent in it); '' when one can. The words: renderer/apply-triage-pick.js. */
  const cannotRead = () => (!browserOf().ready() ? 'noBrowser' : working() ? 'busy' : '');
  const canRead = () => !cannotRead();
  /** Reads one job's application form in the hidden browser without filling or pressing anything; resolves with the mode table's flags, {unreadable: true, why} when it could not be read (cannotRead, a timeout), or null after a Cancel. Takes the job ({url}). */
  let triageCancels = 0;   // counts Cancels, so a read that was waiting for the browser can tell one arrived
  async function triageRead(job) {
    const why = cannotRead();
    if (why) return {unreadable: true, why};
    // Why (#2636 and 18 Dec 2026, QA #18): reconnect or start the owned browser for every read, since a remembered owner can outlive its browser. Show startup and queue time independently.
    const generation = triageCancels, url = job?.url;
    tellWindow('triageStep', {url, step: 'browser'});
    ({owner} = await browserOf().start({port, token: token()}));
    if (generation !== triageCancels) return null;   // Cancel came while the browser was starting: the read is never queued behind it (Gitar on #2636)
    tellWindow('triageStep', {url, step: 'queued'});
    return reader.read(url);
  }
  const unsaved = new Set();   // jobs an earlier run held whose quit hand-over write threw: the poll leaves them out until one saves (Gitar on #2598)
  // Hands one background job to the person through the store's interrupted check (`options`: afterMs, quit) with its own words; -> the saved state, or null when it was not handed over.
  async function handOverInterrupted(item, options) {
    let threw = false;
    const restart = options.quit ? {...options, ...(keeper.has(item.id, item.url) ? {kept: true} : {}), ...(item.stuck === 'stopped' ? {wasStopped: true} : {}), ...(updateInterrupted.has(item.id) ? {resumeOnUpdate: true} : {})} : options;
    const state = await store.interrupted(item.url, item.id, restart).catch(() => { threw = true; return null; });
    if (options.quit) unsaved[threw ? 'add' : 'delete'](item.id);
    if (state?.state === 'queued') return restored(item, state);
    // Why (19 Dec 2026, ae via coordinator 27): a Stop saved just before the app was killed was missing from the list (saved 1.5 s later), whose card still said Ready. Nothing to hand over on a card that looks live: the store's record wins.
    if (!state) {
      const looksLive = item.background?.state && !item.background.manualOverride;
      if (options.quit && !threw && looksLive) cache(item, await store.read(item.url).then(found => (found?.session === item.id ? found : null), () => null));
      return null;
    }
    cache(item, state);
    const note = NOTICES[state.reason] || NOTICES.submission_outcome_unknown;
    notify(activityText('needsYou'), activityHandoff(state.reason, 'outcomeUnknown'), {view: 'sessions', session: item.id}, 'warn');
    tellAway(item, note, state.reason, state);
    log('apply', 'background application cut off handed to the person', {session: item.id, mode: state.mode, reason: state.reason, afterMs: options.afterMs || 0});
    return state;
  }
  // A restart closed this form; it is queued again with any matching answers (lib/kept-forms.js).
  const reopened = new Set();
  function restored(item, state) {
    reopened.add(item.id); cache(item, state);
    log('apply', 'background application reopened after interruption', {session: item.id, mode: state.mode});
    return null;
  }
  // After the hidden browser restarted under them (lib/browser-unanswered.js): every unfinished form it held is queued again in its own mode (lib/background-continue.js). -> true, for the health check.
  /** Whether restoreOpen brings this list item back: the one pick, which the lost-browser watch reads too (createFillWatch kept). */
  const comesBack = item => !!item && !item.outcome && item.stuck !== 'stopped' && mayContinue(item.background);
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
    const handed = [], told = options.quit && updatedStart ? {...options, updated: true} : options;   // Why (7 Nov 2026, review): a poll can reach a held job before the start-up sweep; both say "updated"
    const items = terminals.list().filter(entry => entry.background && !entry.outcome && fits(entry));   // side by side, as restoreOpen
    (await Promise.all(items.map(item => handOverInterrupted(item, told)))).forEach((state, i) => { if (state) handed.push(items[i].id); });
    return handed;
  }
  let updatedStart = false, updateInterrupted = new Set();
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
  const sweepInterrupted = (startedBefore = started) => serial(async () => {
    keeper.sweep();   // kept forms past their days
    const handed = await handOverAll(entry => heldBefore(entry, startedBefore) && !reopened.has(entry.id), {quit: true});
    if (reopened.size) { ({owner} = await browserOf().start({port, token: token()})); wakeBrowser('reopened forms'); }   // the reopened forms fill now, not at the next Apply
    return handed;
  });
  /**
   * While the app runs: a press with no receipt `afterMs` after it was sent is handed to the person too, because a reply that never arrives (the extension closed, the tab gone) has no other reader.
   * Why (2026-10-29, owner: "Hand-off PR first, then the switch"): the extension's watcher hands off after its own two reads, but with the extension closed nothing runs; this is the app's own timer. 3 minutes
   * is far past the watcher's own 20 seconds of reading (submit-watch.js SUBMIT_WAIT_MS), so a reply it is still reading is never taken from it, and short enough that a lost reply is on your list the same session.
   * Returns the session ids it handed over.
   */
  async function sweepStalled(afterMs = STALL_MS) {
    // Why (13 Dec 2026, live check; 20 Dec 2026, A26): a fill that stands still keeps the form reads and its place in the queue for ever, also when its browser is gone; a late verdict finds a run that was handed over.
    const handed = await fills.sweep();
    handed.push(...await held.sweep());   // a job held in queued/preflight on a browser that does not answer (lib/browser-unanswered.js)
    const pressed = await handOverAll(entry => entry.background?.state === 'submitting', {afterMs});   // the cached state (set by every store move) spares the store a subprocess per idle session every 30 s (Gitar on #2451)
    return [...handed, ...pressed];
  }
  async function judgment(body, answer) {
    const context = body?.background, item = itemFor(context?.session);
    if (item && context?.owner && !owner) ({owner} = await browserOf().start({port, token: token()}));
    if (!item || !owner || context.owner !== owner) return null;
    const state = await store.read(item.url);
    if (!state || state.owner !== owner || state.session !== item.id || state.manualOverride) return null;
    const proof = uuid(), signature = formSignature(body.sketch || {});
    judgments.set(proof, {session: item.id, answer, signature, page: String(body.sketch?.url || ''), at: now()});   // page: the address the judge saw, for the send gate (lib/submit-proof.js sendAllowedAt)
    for (const [key, value] of judgments) if (now() - value.at > 120000) judgments.delete(key);
    return {proof, signature};
  }
  // A form read's step or answer: no application item behind it. `over`: the app gave this read up, so the extension presses nothing more for it.
  const readNews = ({action, session, step, ...rest}, id = String(session || '')) => (action === 'triage-read' ? {ok: reader.report(id, rest)} : {ok: reader.step(id, String(step || '')), ...(reader.holds(id) ? {} : {over: true})});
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
      if (payload.action === 'manual') {   loggedHandBack(log, item.id, payload);   // the launch's own words, when a tab could not open
        const state = await markManual(item, wallReason(String(payload.reason || 'needs_user').slice(0, 80), {url: item.url, page: String(payload.page || '')}));
        return {ok: state.ok !== false, manual: true, reason: state.reason, reveal: state.reason !== 'captcha_preflight'};   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      }
      if (payload.action !== 'ready') return {ok: false};
      const judgment = judgments.get(payload.proof);
      if (!judgment || judgment.session !== item.id || now() - judgment.at > 120000) return {ok: false, recheck: true};
      judgments.delete(payload.proof);
      if (stop() || item.stuck === 'stopped') return {ok: true, manual: true, state: await markManual(item, 'stopped')};
      const proof = {...judgment.answer, signature: judgment.signature, page: judgment.page, requiredComplete: payload.requiredComplete === true, held: heldWords(payload.held, judgment.answer),
        factsOnly: payload.factsOnly === true, pageCurrent: payload.pageCurrent === true, safe: payload.safe === true && judgment.answer.confidence >= 0.9};
      if (proof.botCheck) return {ok: true, manual: true, reason: 'captcha_runtime', state: await markManual(item, 'captcha_runtime')};   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      await keeper.snap(item);   // each judged step (a middle one before the next, the last at Ready) is kept on disk: a restart reopens it filled (lib/kept-forms.js)   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      if (proof.step === 'middle') {
        const state = await store.checkpoint(item.url, item.id, owner, proof); cache(item, state);
        return {ok: state.ok !== false, continue: state.state === 'filling', manual: HANDOFF.has(state.state), reason: state.reason};
      }
      const before = latest.get(item.id)?.state, state = await store.ready(item.url, item.id, owner, proof); cache(item, state);
      if (state.mode === 'fill' && state.state === 'ready_for_review') {
        tellFilled(item, before);
        return {ok: true, review: true};
      }
      if (HANDOFF.has(state.state)) return {ok: true, manual: true, reason: state.reason};
      const permit = await store.reserve(item.url, item.id, owner, {...proof, filesLeft: keeper.filesLeft?.(item.id), notTheirs: keeper.notTheirs?.(item.id)}, config());
      const reserved = await store.read(item.url);
      cache(item, reserved, reserved && {via: 'extension', at: now(), dueAt: reserved.readyAt + (config().auto?.waitMin ?? AUTO_DEFAULTS.waitMin) * 60000, state: reserved.state, reason: permit.submit ? 'authorized' : permit.reason});
      if (permit.submit) log('apply', 'one-shot automatic submit authorized', {session: item.id, attempt: permit.attempt, signature: judgment.signature});
      return {ok: true, ...permit, manual: HANDOFF.has(permit.state)};
    });
  }
  async function reveal(id, label = '') {
    return serial(async () => {
      const item = itemFor(id); if (!item) return {ok: false};
      if (!owner) owner = (await browserOf().start({port, token: token(), reuseOnly: true}))?.owner || '';
      if (!owner || (!isTheirs(item) && (await markManual(item, 'review_requested')).ok === false)) return {ok: false, unavailable: !owner};
      const shown = await browserOf().reveal(id, label);
      return {ok: shown === true || shown?.ok === true, found: shown?.found ?? null};
    });
  }
  async function outcome(context, confirmed) {
    const item = itemFor(context?.session);
    if (item && context?.owner && !owner) ({owner} = await browserOf().start({port, token: token()}));
    if (!item || context.owner !== owner) return {ok: false};
    const state = !context.attempt && confirmed === true ? await store.humanReceipt(item.url, item.id, owner, context.humanAt) : await store.receipt(item.url, item.id, context.attempt, confirmed);
    if (state.ok === false) return state;
    cache(item, state);
    // Why (8 Nov 2026, owner: "an e-mail for every automation"): only an attempt the app itself pressed (context.attempt) and the site confirmed is Full automation sending; the person's own press never is.
    if (context.attempt && confirmed === true && state.state === 'receipt_confirmed') { try { (applied ||= appliedMessageFor(storage)).add({id: item.id, title: item.title, company: item.company, at: now()}); } catch (error) { log('apply', `applied message not queued: ${error.message}`); } }   // a mail that cannot be queued never undoes the receipt
    return {ok: true};
  }
  async function cancel(id) {
    return serial(async () => {
      if (!owner) ({owner} = await browserOf().start({port, token: token()}));
      const item = itemFor(id); if (!item) return {ok: false};
      const ended = await markManual(item, 'cancelled');
      if (ended?.why === 'sending') return {ok: false, why: 'sending', closed: false};   // its tab reads the site's reply
      return {ok: true, closed: await browserOf().closeSession(id)};
    });
  }
  /** The person's "It was not sent" on a pressed job (store.notSent), and its tab closes. -> whether the job held such a press. Called only by the window's own handlers. */
  const notSent = url => serial(async () => { const item = terminals.byUrl(url); return !!await store.notSent(url) && (item?.background && await browserOf().closeSession(item.id).catch(() => false), true); });
  /**
   * The person's Stop on one hidden-browser application (the card, ⌘K): handed to them in the store at once. -> the saved state, or null (unknown, already theirs, being sent or sent).
   * Why (5 Nov 2026, review of [ap] 6/7): the Stop was only a mark on the session that the next poll read, and the job's own fill report cleared it first
   * (session-flow.js reported → clearStuck), so the job went on to Ready and, in Full automation, to its press. A job being sent is left alone, as Cancel does.
   */
  // The one guarded hand-over of a hidden run (Stop, a dead end): this item's own run, not already handed over, in a state `allowed` accepts. -> the saved state, or null.
  // kept(id): restoreOpen's own pick, kept form or not: an unfinished form comes back after its browser died (owner, 19 Dec 2026: "Yes, always continue").
  const fills = createFillWatch({terminals, progress, running: () => browserOf().running?.(), check: () => health.check(), revive: () => health.revive(), kept: id => comesBack(itemFor(id)), log, handOver: id => handOverIf(id, state => FILL_HANDOVER.includes(state), 'no_progress')});
  const held = createHeldWatch({now, terminals, past: id => progress.past(id), check: () => health.check(), handOver: id => handOverIf(id, state => ['queued', 'preflight'].includes(state), 'browser_session_unavailable')});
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
    // Only a page with no form and nothing the person must do: an account page is the extension's own hand-off (sign_in_required), and a bot check,
    // an incomplete form or a told outcome keeps its own path (the form judge, extension/background-session.mjs observe) and stays with the person.
    if (!event?.session || event.why !== 'no-form' || event.needs) return null;
    return handOverIf(String(event.session), beforeForm, 'no_form');   // filling: a form was reached, its steps stay the person's
  }
  async function page(id) { return itemFor(id) ? browserOf().pageSocket(id) : null; }   // The live view reads only this hidden session's own tab.
  // The page's own sending button for the app's Submit (the person's press): only while the form judge's ready stands, never after a hand-off. With `press`, the Send itself, held as a press (store.personPress).
  async function submitControl(id, press = null) {
    const item = itemFor(id); if (!item) return press ? {ok: false, why: 'not_ready'} : ''; if (press) { try { return await store.personPress(item.url, item.id, press); } finally { const state = await store.read(item.url).catch(() => null); if (state) cache(item, state); } }   // cached as pressed, so the 3-minute sweep (sweepStalled) can hand it over (Codex on #4938)
    const state = await store.read(item.url);
    return state?.session === item.id && state.state === 'ready_for_review' && !state.manualOverride && typeof state.submitControl === 'string' ? state.submitControl : '';
  }
  /** The person's Submit in Chrome ('submit-pressed'), or the page's refusal of it ('submit-refused'): the store's mark, which holds every automatic send of the job. */
  const personPress = async (type, url, press) => {
    const settled = type === 'submit-refused';
    await (settled ? store.pressRefused : store.pressedInChrome)(url, press);
    log('apply', settled ? 'the page refused the Submit pressed in Chrome' : 'Submit pressed in Chrome: no automatic send of this job', {session: press.session});
  };
  // A destination move runs before the hand-off commits so a failure leaves the original form open.
  async function handOver(id, read, {reason = 'opened_in_browser', needed = false, prepare} = {}) {
    return serial(async () => {
      if (!owner) ({owner} = await browserOf().start({port, token: token()}));
      const item = itemFor(id); if (!item) return {ok: false};
      const address = await browserOf().pageSocket(id).catch(() => null);
      const handoff = address ? await read(address).catch(() => null) : null;
      if ((needed || prepare) && !handoff) return {ok: false};
      const manual = await markManual(item, reason, prepare && (() => prepare(handoff)));
      if (manual.ok === false) return {ok: false, why: manual.why || ''};   // not saved: the hidden form stays and nothing opens (A34)
      await browserOf().closeSession(id).catch(() => false);
      log('apply', 'background application opened in the person\'s browser', {session: item.id, handoff: !!handoff});
      return {ok: true, handoff};
    });
  }
  // cs 4/4 (lib/background-apply-cloud.js): which items the cloud may hold, the move of one, the site's outcome written back.
  const cloud = createCloudSide({store, terminals, serial, cache, itemFor, closeSession: id => browserOf().closeSession(id), notify, tellAway, applied: () => (applied ||= appliedMessageFor(storage)), log, now, ownFile: keeper.ownFile});
  return {continuing: () => reopened.size, heldParts: {store, owner: () => owner, browser: browserOf, cache, serial, keeper, reopen: async (item, state) => { restored(item, state); terminals.clearStuck?.(item.id); ({owner} = await browserOf().start({port, token: token()})); wakeBrowser('a continued form'); }}, cloud, personPress, enqueue, canQueue, releaseEnded, markUpdatedStart, handle, judgment, reveal, outcome, moved: id => { progress.sign(id); held.sign(id); }, keepForms, keepEdit, cancel, notSent, stopOne, stopMany: ids => stopBackground(ids, {itemFor, browser: browserOf, stopOne}), endHandoff, deadEnd, page, submitControl, handOver, sweepInterrupted, sweepStalled, canRead, cannotRead, triageRead, cancelTriage: () => { triageCancels += 1; return reader.cancelAll(); }};
}
