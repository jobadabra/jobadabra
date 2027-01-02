// The application flow's IPC (moved out of main.js, 8 Oct 2026): Apply and Apply with Claude, the form page's review state, watch and focus, showing a
// job's form tab, un-applying, outcomes, the sign-in password and credentials, Google connection, open tabs and which forms are open, the
// extension's state and the learned answers. It hands back showForm for the browser handlers. A FLOW FILE (docs/flows/applying.md): changing
// it runs the whole scenario matrix (npm run flows). Guards: the apply, review and credentials tests in desktop/test and the e2e rows.
import {featureUsed} from './feature-steps.js';
import {chromeMove} from './one-live-form-wiring.js';
import * as applicationOutcomes from './outcomes.js';
import * as apply from './apply.js';
import {trackBatch} from './batch-flow.js';
import * as critical from './critical.js';
import * as credentials from './credentials.js';
import * as profileAccounts from './profile-accounts.js';
import * as extensionInstall from './extension-install.js';
import * as github from './github.js';
import * as pipeline from './pipeline.js';
import * as questions from './questions.js';
import * as questionLists from './question-lists.js';
import * as questionVerdicts from './question-verdicts.js';
import {queueMissing} from './queue-job-missing.js';
import * as questionDismissed from './question-dismissed.js';
import {claudeAi} from './question-ai.js';
import {answerKey} from './question-answer.js';
import {placeOne} from './learn-later.js';
import * as review from './review.js';
import {noteTabMiss} from './tab-expect.js';
import * as server from './server.js';
import {listenState, unheardForms} from './server-listen.js';
import {staleExtensionNote} from './extension-target.js';
import {extensionReady} from './extension-ready.js';
import * as sitePassword from './site-password.js';
import {leaveOut} from './scheduled-apply.js';
import * as terminals from './terminals.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import {createCheckFirst} from './apply-check-first.js';
import {createAutoCheck} from './auto-check.js';
import fs from 'node:fs';
import {GOOGLE_KEYCHAIN, GOOGLE_SCOPES_KEYCHAIN} from './google-keys.js';
import {registerGmailHandlers} from './gmail-imap-handlers.js';
import {registerGoogleConnect} from './google-connect-handlers.js';
import os from 'node:os';
import {log as appLog} from './log.js';
import {createTakeOver} from './ladder/rung5-takeover.js';
import {SHOW_RESUME_CLAUDE} from '../renderer/claude-help.js';
import {pageKeyOf, startRun} from './ladder/rung5-takeover-teach.js';
import {extensionGate as installedGate} from './extension-gate.js';
import {listTabs, openFormTab} from './form-tab.js';
import {sessionsNamedIn, sessionsWithTab} from './session-tab.js';
import {sharedCheck} from './shared-check.js';
import {ownSecretHints} from './secrets.js';
import {withAccounts, withCompanies, withoutHost} from './site-accounts.js';
import {isTwin} from './twin.js'; import {calledOff, phoneFiller, setPhoneFiller} from './phone-apply.js';
import {OUTCOME_STAGES as BOARD_STAGES} from '../renderer/jobs-board-rules.js';
import {demoFormsOpen, demoPath, demoTriageMatch, demoTriageRead, blocked} from './demo.js';
import {compareReads, matchReads} from './triage-match.js';
import {savedFactsFor} from './check-facts-given.js';
import {useSavedFacts} from './ask-sources.js';
import {createReadiness} from './apply-readiness.js';
import {withinLimit} from './pending-match.js';
import {cloudReadOf, keepReadiness} from './apply-readiness-registry.js';
import {onAnswerSaved} from './saved-answers.js'; import {refillChanged} from './refill-changed.js'; import {changedFactsFor} from './changed-facts.js';
import {underWay} from './under-way.js';
import {onKeyVerdict, onPlanVerdict} from './ai/refusals.js';
import {inUse} from './ai-needed.js';
import {ENGINE} from '../renderer/ai-engines.js';
import {batchHooks, createBatchState} from './apply-batch-state.js'; import {recordBatch} from './apply-batch-record.js';
import {applyOf, batchOf, modeBuilt, modeRunner} from '../renderer/apply-settings-model.js';
import {pressedUnsure} from '../renderer/ready-groups.js';
import {postingGone} from '../renderer/open-to-apply.js';
import {networkUp} from './network-up.js';
import {openFlow, storeRoute} from './open-flow.js';
import {shownJobs} from './shown-list.js';
import {answeredHere} from './placeless-permits.js';
import {judgeOne, keepAnswer} from './answer-keeping.js';
import * as declarations from './declarations.js';
import {keptFormsFor} from './kept-forms.js';
import {registerLearnedSources} from './learned-sources-handlers.js';

/** One hidden-browser form read for the Jobs page: its flags, {unreadable: true, why} when it could not be made, null after a Cancel. A failure is logged with the job, never swallowed. */
// Why (#2650, 1 Nov 2026): a browser-start error became a silent null, so a read that never reached its chip left no cause in any log; since 13 Dec 2026 the job's row gets the cause too ('notStarted', or 'offline' since 20 Dec 2026), never a null.
// Why (the owner's app.log, 19 Dec 2026, via coordinator 27): with no network 15 forms in two minutes read as "could not read this form", and the schedules left those jobs out for good. A page that failed while the network is down says 'offline': the form was never tried; a posting that is gone was answered, so it stays gone.
export function triageReadOrWhy(read, url, log = appLog, online = networkUp) {
  const named = async found => (found?.unreadable === true && !postingGone(found) && !(await online()) ? {unreadable: true, why: 'offline'} : found);
  return Promise.resolve().then(() => read({url})).catch(error => { log('apply', 'triage: the form read failed', {url, error: String(error?.message || error).slice(0, 300)}); return {unreadable: true, why: 'notStarted'}; }).then(named);
}
export const extensionGate = installedGate;   // what main.js hands to every handler that opens a Chrome form

// A kit answer from prepareKitFor that came from a gate (Notion, move, allowance, no AI) and not from a draft that ran: a draft that ran always answers `stopped` or `ineligible`.
const RETRY_LOOK_MS = 60 * 1000;   // how often the app looks for a form whose next match is due
// Why (8 Nov 2026, Gitar on #3578): Apply readiness reads the form after a draft that failed, never after a gate, which must start nothing.
const refusedOrDrafted = kit => (kit?.ok === false && kit.stopped !== true && !('ineligible' in kit) ? {...kit, refused: true} : kit);

// Which of a kit draft's notices show (prepareKitFor's options), by who asked Apply readiness: a press on one job says all; a batch or Ready's night says a failure only, as their
// old direct draft did (code review of R2, 8 Nov 2026: the batch's "could not be prepared" notice was lost); the Jobs check says nothing (each job's line does).
const KIT_NOTICES = {all: {}, failures: {quiet: true}, none: {quiet: true, silent: true}};
/** A failed Connect Google's trace for the app log: takes the engine's output lines, returns the last 3 with the home folder written as ~ (never fails; [] for none). */
export const googleFailLines = (lines, home = os.homedir()) => lines.slice(-3).map(line => line.split(home).join('~'));

// Why (18 Dec 2026, QA N04): a held field (by its place, then its label), or the site's check (A208), belongs to this session's owned browser even when ordinary Chrome has the same posting open.
async function showHeldForm(item, label, background, demo, what, place) {
  if (item.stage === 'window') return {taken: false, went: 'window'};
  if (demo || item.outcome || item.background.state === 'submitting' || pressedUnsure(item.background)) return {taken: false, went: 'live'};
  const result = await background.reveal(item.id, label, what, place).catch(() => null);
  return {...result, taken: result?.ok === true, went: 'live'};
}

/** Where an open question stands on the page, from the window (renderer/asked-items.js `place`): the page's own key of the field, the cover letter's box, or which of the fields with no name. null: only its label. */
const placeOf = given => {
  const key = String(given?.key || '').slice(0, 40), unnamed = Math.min(Math.max(Math.trunc(Number(given?.unnamed)) || 0, 0), 40);
  return key || unnamed || given?.letter === true ? {...(key ? {key} : {}), ...(unnamed ? {unnamed} : {}), ...(given.letter === true ? {letter: true} : {})} : null;
};

export function registerApplyHandlers(ctx) {
  const {DEMO, applyRunner = apply, background: givenBackground = null, storedCheck: givenStoredCheck = null, clock = Date.now, extensionGate = () => null, aiNeeded = () => null, allowanceBlock, claudeConsent, cloud, here, ipcMain, log, nativeTheme = {shouldUseDarkColors: false}, needsNotion, prepareKitFor, tailorCv = null, finishJob = null, getRecipeReporter, startClaude, storage, toWindow, track, staleNote = () => staleExtensionNote(server.extensionSeen(), server.latestExtension())} = ctx;
  // Why (7 Nov 2026, owner's 0.9.13 retest): old extension code filled the forms and nothing said so; a press that opens Chrome says it ('' when the copy is current or unknown). Not for the hidden browser: it carries its own copy.
  const withNote = result => (result?.ok ? {...result, extensionNote: staleNote()} : result);
  const needExtension = () => (DEMO ? null : extensionGate());   // a Chrome form with no extension to fill it: install it first (lib/extension-gate.js)
  const background = givenBackground || backgroundApplyFor(storage); setPhoneFiller(phoneFiller({DEMO, allowanceBlock, aiNeeded, applyRunner, background, needsNotion, storage, clock, prepare: asked => readiness.applyReadiness(jobOf(asked), {notices: 'all'}), held: url => batches.current()?.state === 'preparing' || checkFirst.holds(url)}));   // a test hands in a controller over a fake store and browser; the iPhone's Apply (lib/phone-apply.js)
  server.setVisitRoute('/extension/background-apply', payload => background.handle(payload));
  // Apply readiness (R1, spec 2026-11-07-apply-readiness-design.md): ONE step per job, its kit when missing, then its stored form check or one fresh read in the hidden browser (lib/apply-readiness.js). The demo has no hidden browser or store: it reads what settings.demoTriageReads names (lib/demo.js).
  const matchLogged = withinLimit(asked => matchReads(storage, asked).catch(error => { appLog('apply', 'triage: the question match failed', {error: String(error?.message || error).slice(0, 300)}); return {}; }));   // one matcher, one time limit and one log line for every caller
  const readiness = keepReadiness(storage, createReadiness({storage, prepareKit: (code, name, {notices = 'none', again = false} = {}) => prepareKitFor(code, name, {...(KIT_NOTICES[notices] || KIT_NOTICES.none), again}).then(refusedOrDrafted), readForm: (job, {look = false} = {}) => cloudReadOf(storage)?.readForm(job) ?? triageReadOrWhy(given => background.triageRead({...given, look}), job.url), lift: url => background.liftLimit?.(url), log: appLog, cannotRead: () => (cloudReadOf(storage) ? '' : background.cannotRead?.() || ''),   // our servers read without the browser here
    match: asked => matchLogged(asked), compare: withinLimit(asked => compareReads(storage, asked)), underWay: job => underWay(storage, job), onStep: step => toWindow('triageStep', step), onStored: (url, read) => toWindow('readinessStored', {url, read})}));
  if (!DEMO) setInterval(() => { readiness.retry().catch(error => appLog('apply', 'readiness: the next try of a match failed', {error: String(error?.message || error).slice(0, 200)})); }, RETRY_LOOK_MS).unref?.();   // the forms a busy AI left unmatched (lib/pending-match.js)
  if (!DEMO) onAnswerSaved(storage, () => Promise.allSettled([readiness.compareAgain(), refillChanged({items: terminals.list(), parts: background.heldParts, changed: changedFactsFor(storage)})]));
  // Plan 3/3 (owner, 19 Dec 2026): after each Find jobs, up to 5 new Strong matches are checked in the background, shown as Check jobs' own progress (renderer/pages/jobs-triage.js heardAuto).
  if (!DEMO) pipeline.whenSearchEnds(createAutoCheck({storage, readiness, list: store => pipeline.jobs(store, 5000), open: url => !!terminals.byUrl(url), progress: state => toWindow('autoCheck', state), log: appLog}));
  const storedCheck = givenStoredCheck || (DEMO ? async () => null : readiness.storedCheck);
  const named = job => [job?.title, job?.company].filter(Boolean).join(' · ');   // the kit's notices name the job as "Role · Employer", as the old draft did
  const jobOf = job => ({url: String(job?.url || ''), code: String(job?.code || ''), title: String(job?.title || ''), kit: job?.kit === true, posted_at: String(job?.posted_at || '')});
  // Why (8 Nov 2026, R2): the demo has no engine to draft a kit, so a press on one job (`say`) answers as a blocked action, the way its old prepareKit call did; the demo's check still reads its named forms.
  const demoPress = () => { appLog('demo', 'a blocked action was called', {name: 'applyReadiness'}); return {kit: blocked('applyReadiness'), check: null, stored: false}; };
  ipcMain.handle('applyReadiness', async (_, job, options) => (DEMO && options?.say === true ? demoPress() : DEMO ? {kit: {ok: true}, check: await demoTriageRead(storage.settings(), String(job?.url || '')), stored: false} : readiness.applyReadiness(jobOf(job), {notices: options?.say === true ? 'all' : 'none', form: options?.say !== true}).then(done => (done.kit?.needsNotion || done.kit?.needsMove || done.kit?.needsAi ? {...done, ...done.kit} : done))));   // Why (#3573 review; R2, 8 Nov 2026; an AI that cannot run, 11 Dec 2026): a store, move or AI gate rises to the answer's top, where preload opens its dialog and repeats the call; `form` (13 Dec 2026) marks a check, which drafts no kit while no form can be read; `say` marks one job's press, whose kit notices all show   // app.log (lib/log.js), not the window log: it keeps a line only while a pipeline task runs (Gitar, #2867)
  // L2b: the check's simple forms' required questions matched against Your details in one go: {url: {missing, unjudged}}; each matched form is then stored. The demo names its answer in settings.demoTriageMatch (lib/demo.js).
  const askedOf = reads => (Array.isArray(reads) ? reads : []).map(read => ({url: String(read?.url || ''), questions: (Array.isArray(read?.questions) ? read.questions : []).map(String).slice(0, 30), ...(Array.isArray(read?.picks) ? {picks: read.picks.filter(Number.isInteger)} : {}), ...(Array.isArray(read?.consentControls) ? {consentControls: read.consentControls.filter(Number.isInteger)} : {})})).filter(read => read.url).slice(0, 50);
  ipcMain.handle('applyReadinessMatch', (_, reads) => {
    const asked = askedOf(reads);
    return DEMO ? demoTriageMatch(storage.settings(), asked) : readiness.settle(asked);
  });
  // Why (14 Nov 2026, #4325): the drawer's "Fix all" / "Add it" / "Answer it" first put this job's missing questions in the queue (lib/queue-job-missing.js), then open it; when the queue closes the drawer reads the stored check again.
  ipcMain.handle('queueJobMissing', (_, job) => (DEMO ? {ok: true, items: [], added: 0} : needsNotion('profile') || queueMissing(storage, {...jobOf(job), company: String(job?.company || '')}, {check: readiness.storedCheck, questions, verdicts: questionVerdicts}).catch(error => ({ok: false, reason: String(error?.message || error)}))));
  const demoStored = async url => { const read = await demoTriageRead(storage.settings(), url), match = demoTriageMatch(storage.settings(), [{url}])[url]; return read && (match ? {...read, match} : read); };   // the demo's check and its match are two settings
  ipcMain.handle('applyReadinessStored', (_, job) => (DEMO ? demoStored(String(job?.url || '')) : readiness.keptCheck(jobOf(job)).catch(() => null)));
  // The held batch's own match (lib/apply-check-first.js matchAll): the same call, without readiness's store step, so it never clears the form-check dialog's waiting reads.
  const matchHeld = reads => { const asked = askedOf(reads); return DEMO ? demoTriageMatch(storage.settings(), asked) : matchLogged(asked); };
  ipcMain.handle('triageCancel', () => { readiness.cancel(); return background.cancelTriage(); });
  // A Full automation batch checks its forms first, then the person confirms the split (spec 2026-11-07-full-automation-check-first; owner, 7 Nov 2026): the held batches and their reads live in the app (lib/apply-check-first.js).
  // storedCheck(job): the check prepared with the job's kit, fresh, or null: Apply readiness's own reader (lib/apply-readiness.js), unless a test hands one in.
  const checkFirst = createCheckFirst({calledOff, stored: storedCheck, match: matchHeld, read: job => (DEMO ? demoTriageRead(storage.settings(), job.url) : readiness.applyReadiness(jobOf(job)).then(done => done.check, error => { appLog('apply', 'readiness: the held batch read failed', {error: String(error?.message || error).slice(0, 200)}); return null; })),   // Why (8 Nov 2026, R2; 2 Jan 2027): the held batch's read goes through the same step, so a stored check is reused instead of a second form read (a fresh simple form is stored only once a question match judged it); one the person or the phone called off is left out (calledOff)
    settings: () => storage.settings?.(), enqueue: (jobs, mode, batch, eligibility) => background.enqueue(jobs, mode, batch, eligibility), openInChrome: jobs => applyRunner.openInChrome(storage, jobs, {move: chromeMove(storage)}), chromeBlocked: needExtension});
  const holdForCheck = async (jobs, batch, eligibility) => {
    const can = await background.canQueue('auto', batch, jobs);   // the batch's own Full automation confirmation, the browser and free slots, refused before the check with enqueue's own answer
    return can.ok ? await checkFirst.hold(jobs, {batch, eligibility}) : can;
  };
  ipcMain.handle('applyCheckRead', (_, plan, url) => checkFirst.readOne(plan, url));
  ipcMain.handle('applyCheckMatch', (_, plan) => checkFirst.matchAll(plan));
  ipcMain.handle('applyCheckConfirm', async (_, plan, autoUrls) => {
    const blocked = needsNotion('apply') || aiNeeded() || await allowanceBlock();   // checked again: the answer may come many minutes after Start
    if (blocked) { checkFirst.cancel(plan); return blocked; }
    return withNote(await recordBatch(storage, {}, () => trackBatch('checked', track, () => checkFirst.confirm(plan, Array.isArray(autoUrls) ? autoUrls : []))));   // the In Chrome group opens Chrome tabs: the stale-extension note applies
  });
  ipcMain.handle('applyCheckCancel', async (_, plan) => {
    const {held} = checkFirst.cancel(plan);
    if (held && !DEMO) await background.cancelTriage();   // Why (7 Nov 2026, the owner's choice on the fa sketch): Cancel ends the whole batch, so its read in flight stops too; an ended or unknown batch stops nothing
    return {ok: true};
  });
  /** One Apply batch, the one way in: the window's press (no `list`) and the schedule (lib/scheduled-apply.js, `list` = a reader of only the jobs it may take). -> the batch's answer, or the gate that refused it. */
  // Why (13 Dec 2026): the queue refused a batch with no browser only after its missing kits were drafted (about 40 s and AI credit each); this says it before, with the same answer, which the dialog turns into the download. Awaited since canQueue also reads free slots (18 Dec 2026, lib/background-slots.js). -> that refusal, or null.
  const noBrowserFor = async (hidden, applyMode, batch) => { const can = hidden ? await background.canQueue?.(applyMode, batch, []) : null; return can?.code === 'BACKGROUND_BROWSER_MISSING' ? can : null; };
  // The batch preparing when the app closed, in its own file (never Settings: a batch's pick writes nothing there, owner 7 Nov 2026): said once at the next start (lib/apply-batch-state.js).
  const openFile = () => storage?.path?.('apply-batch-open.json');
  const readOpen = () => { const file = openFile(); try { return file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; } catch (error) { log('apply', `the open batch could not be read: ${error.message}`); return null; } };
  const keepOpen = open => { const file = openFile(); if (!file) return; try { if (open) fs.writeFileSync(file, JSON.stringify(open)); else fs.rmSync(file, {force: true}); } catch (error) { log('apply', `the open batch could not be kept: ${error.message}`); } };
  const batches = createBatchState({toWindow, open: readOpen(), keep: keepOpen});   // the one Apply batch a person started, while it prepares; one the app's quit cut off is said at the next start
  // The batch run's kit, tailor, report and signal (lib/apply-batch-state.js batchHooks): a batch the person started (no `list`, not refused for the browser) gets its card, deadlines and the AI stop.
  const answered = (engine, ok) => {
    if (engine && engine === inUse(storage.settings())) batches.recovery(ok);
  };
  onKeyVerdict(({engine, ok}) => answered(engine, ok));
  onPlanVerdict(({family, ok}) => {
    const id = inUse(storage.settings());
    if (ENGINE[id]?.program && ENGINE[id].family === family) answered(id, ok);
  });
  pipeline.onRunEnd(({result}) => {
    const ai = result?.ai;
    if (ai?.answered || ai?.stopped) answered(ai.engine, !ai.stopped);
  });
  const hooksFor = (options, list, noBrowser, applyMode) => batchHooks(!list && !noBrowser ? batches.begin(Math.max(1, Math.min(10, Number(options?.n) || 1)), applyMode, options) : null, {toWindow, log: appLog,
    kit: job => readiness.applyReadiness({...jobOf(job), title: named(job)}, {notices: 'failures'}).then(done => done.kit),
    tailor: options?.tailorFirst === true && tailorCv ? job => tailorCv(job.code, named(job), {show: false, quiet: true}) : null});
  const runBatch = (options, {mode, applyMode, list, batch, hooks, noBrowser}) => {
    const hidden = mode === 'background';
    const trackMode = hidden ? (applyMode === 'auto' ? 'auto' : 'fill') : mode === 'agents' ? 'agents' : 'chrome';
    const admit = hidden && background.canQueue ? jobs => background.canQueue(applyMode, batch, jobs) : null;
    const enqueue = (jobs, which, eligibility) => which === 'auto' && options?.checkFirst === true
      ? holdForCheck(jobs, batch, eligibility)
      : (hooks.report('Queuing the applications', {step: 'queue'}), background.enqueue(jobs, which, batch, eligibility, {signal: hooks.signal}));   // the card's own line for it: with the jobs chosen at once, this is its first wait (A57)
    let prepared = false;
    const report = (text, info) => { prepared ||= ['kit', 'tailor'].includes(info?.step); hooks.report(text, info); };
    const opened = work => (hidden && !list && !noBrowser ? openFlow.batch(storeRoute(storage.settings()), work, () => prepared) : work());   // the person's own press: how long until its first form opens
    return hooks.run(() => opened(() => trackBatch(trackMode, track, async () => noBrowser || applyRunner.start(storage, {...options, mode, applyMode},
      undefined, list, undefined, undefined, hooks.kit, report, {signal: hooks.signal, tailor: hooks.tailor, admit, enqueue, move: chromeMove(storage), shown: hidden && !list ? asked => shownJobs(storage, asked) : null}))));   // the schedule and Chrome read the whole list: only a queued job is read again in the store before it starts
  };
  const applyBatch = async (options, {list} = {}) => {
    const fromSettings = options?.mode === 'settings';   // Why (27 Oct 2026, owner): read after the first-choice gate replays the held call, so Start never uses a stale mode
    // Why (7 Nov 2026, owner, #3363: "We don't want to change the settings from the Apply to jobs"; "we can choose a different apply mode every time, for every new batch"): a call with a `pick` (the dialog's card) runs
    // THIS batch in that mode and writes nothing to Settings; its Full-automation confirmation is the one this call carries (batchConfirmation). A call with no pick follows the saved mode.
    const settings = fromSettings ? storage.settings() : null;   // read only for a Settings-driven call: a gate's call with no settings (extension-gate.test.js) never reaches it
    const picked = fromSettings && modeBuilt(options?.pick) ? options.pick : '';
    // Why (owner, 3 Dec 2026: "remove the 'How should Jobadabra apply for you?' popup/step from the batch"): the pick in Apply to jobs IS the person's choice for this batch, stamped
    // now (chosenAt) like its Full automation yes; a single job's ⋯ pick (applyOne) still needs the choice saved in Settings.
    const batch = !picked ? null : {...batchOf(picked, options, settings, clock()), chosenAt: new Date(clock()).toISOString()};
    const applyMode = fromSettings ? picked || applyOf(settings).mode : '';
    const mode = fromSettings ? modeRunner(applyMode) : options?.mode;   // applyOf returns a built mode only: it always has a runner
    // Why (2026-10-28, Background apply B): the hidden browser runs only the person's saved mode, never a runner name the window sends.
    if (mode === 'background' && !fromSettings) return {ok: false, error: 'Choose Background automation in Settings → Apply first.'};
    const agents = mode === 'agents', hidden = mode === 'background';
    // Why (owner, 8 Dec 2026, AI switch point 5): an AI that cannot run says why and offers the AI to go back to (lib/ai-needed.js); the window asks, Switch back runs this press again.
    const blocked = needsNotion('apply') || aiNeeded() || await allowanceBlock() || (agents || hidden ? null : needExtension());   // the hidden browser carries its own copy of the extension
    if (blocked) return blocked;
    const noBrowser = await noBrowserFor(hidden, applyMode, batch);
    if (agents && !SHOW_RESUME_CLAUDE) return {ok: false, error: 'Applying by session is not available in this version. Use Fill in Chrome.'};
    if (agents && !(await claudeConsent())) return {ok: false, error: 'Apply with Claude is off. Use Fill in Chrome, or allow it next time.'};
    // Why (16 Dec 2026, owner: "can [this] also go in the background?"): a manual batch keeps its chosen mode for the toast and restart (17 Dec 2026), with Stop and a deadline per
    // step, and stops at the AI's first "cannot go on" (lib/apply-batch-state.js); a scheduled run (`list`) keeps its own report.
    const hooks = hooksFor(options, list, noBrowser, applyMode);
    // Why (17 Dec 2026, the owner's app quit mid-batch on 16 Dec without asking): a batch the person started is work a quit must not cut off unasked (lib/critical.js), like an export.
    const important = !list && !noBrowser ? work => critical.during('Preparing your Apply batch', work) : work => work();
    const started = await recordBatch(storage, {on: !list && !noBrowser, asked: Number(options?.n) || 0, state: batches.current}, () => important(() => runBatch(options, {mode, applyMode, list, batch, hooks, noBrowser})));
    return hidden ? started : withNote(started);
  };
  ipcMain.handle('apply', (_, options) => applyBatch(options));
  ipcMain.handle('applyBatchStop', () => { const codes = batches.current()?.jobCodes; calledOff({codes, all: !codes?.length}); return batches.stop(); });   // the batch card's Stop (renderer/pages/sessions.js)
  ipcMain.handle('applyBatchForget', () => batches.forget());   // the card of a batch that ended with the app: Start again opened the Apply dialog
  ipcMain.handle('applyBatchState', () => batches.current());   // a window that opens or reloads mid-batch draws its card
  ipcMain.handle('applyOne', async (_, url, details, pick) => {
    const gate = needsNotion('apply') || aiNeeded();   // an AI that cannot run: its reason and the AI to go back to (lib/ai-needed.js)
    if (gate) return gate;
    // Why (7 Nov 2026, owner; R2, 8 Nov 2026): one job runs in the saved mode unless its ⋯ menu picked one (below), always with the saved eligibility preference, captured on its hidden queue item.
    // Why (8 Nov 2026, owner, R2: "Yes, as drawn"): a mode picked in the job's ⋯ menu (`pick`) is that job's only and writes nothing to Settings; a Full automation pick carries its own confirmation (batchConfirmation), as a Jobs-dialog pick does.
    const settings = storage.settings(), applySettings = applyOf(settings), picked = modeBuilt(pick?.mode) ? pick.mode : '';
    const applyMode = picked || applySettings.mode, batch = !picked ? null : batchOf(picked, pick, settings, clock());
    const hidden = modeRunner(applyMode) === 'background' ? {applyMode, enqueue: (jobs, which) => background.enqueue(jobs, which, batch, {allowIneligible: applySettings.allowIneligible})} : null;
    const blocked = await allowanceBlock() || (hidden ? null : needExtension());
    if (blocked) return blocked;
    const result = await (DEMO ? applyRunner.openOne(url, {session: 'demo'}) : applyRunner.applyOne(storage, url, details || {}, {...(hidden ? {hidden} : {}), move: chromeMove(storage)}));   // applyRunner is lib/apply.js unless a test hands in its own; a direct `apply.` call here ignored the fake (7 Nov 2026: 3 real tabs)
    if (result?.ok) { track('apply_started', {how: hidden ? 'background' : 'extension'}); featureUsed('apply'); }
    return hidden ? {...result, background: true} : withNote(result);   // `background`: the window says it queued (Sessions), never "Opened in Chrome"
  });
  // Checked session workflows share the production registration with the offline app scenario tests.
  ipcMain.handle('applyWithClaude', (_, url, details = null) => startClaude(url, details));
  const takeOver = createTakeOver({enabled: SHOW_RESUME_CLAUDE, startClaude, storage, appLog, toWindow, onStarted: url => startRun(pageKeyOf(url))});   // the panel's button or countdown and the session card's: the person's own request, once per application (lib/ladder/rung5-takeover.js)
  server.setTakeOverHandler(takeOver);
  ipcMain.handle('takeOverClaude', (_, url, details, consent) => takeOver({url, host: '', consent: !!consent,
    job: details ? {title: details.title, company: details.company, location: details.location, work_mode: details.workMode} : null}));
  server.setClaudeAutoHandler(event => {   // the panel's "Always let Claude finish when I'm stuck" box: the same switch as Settings
    storage.saveSettings({claudeAuto: !!event.on});
    appLog('extension', `always let Claude finish when stuck: ${event.on ? 'on' : 'off'} (from the panel)`);
  });
  // The form page and this page in step (lib/review.js): what to track in the form, and "show me this field".
  // Demo: each form's tab opened 12 minutes ago, so the card's "open for" reads the same in every screenshot.
  ipcMain.handle('reviewStates', () => (DEMO ? JSON.parse(fs.readFileSync(demoPath(here, 'review.json'), 'utf8'))
    .map(state => ({tabAt: Date.now() - 12 * 60 * 1000, ...state})) : review.allStates()));
  ipcMain.handle('reviewWatch', (_, id, items) => {
    appLog('review', `watch ${id}: ${(items || []).length} field(s)`, {labels: (items || []).map(item => String(item.label).slice(0, 60))});
    return review.setWatch(String(id), items);
  });
  // The extension first: the form page takes the request, brings its own tab forward and scrolls to the field (no
  // macOS permission needed, never the wrong tab). Only when no page answers does the app look for the tab itself.
  const showForm = async (id, label, url, company) => {
    const key = String(id), name = String(label || '');
    // On a Mac the form tab is found and brought forward first, through Chrome's own tab list: at once, whatever the page is
    // doing (a background tab's timers are slow). One attempt: it worked, or it says no tab is this job's form.
    if (process.platform === 'darwin' && !isTwin()) {   // a twin finds its tab through its own extension (lib/twin.js)
      // The session's own tab, by its bound id or the id in its address (lib/session-tab.js): nothing else is ever taken.
      const direct = await openFormTab({id: key, boundTab: review.tabOf(key)}).catch(() => 'none');
      if (direct !== 'tab') {
        appLog('review', `show ${key}: this session owns no open tab; nothing queued`, {went: direct, boundTab: review.tabOf(key)});
        review.forget(key);
        return {taken: false, went: 'none', found: null};
      }
      if (!name) { appLog('review', `show ${key}: went straight to the form tab`, {went: direct, boundTab: review.tabOf(key)}); return {taken: true, went: direct, found: null}; }
      // A field: the tab is in front now, so its page checks in quickly and scrolls to it.
      review.queueFocus(key, name);
      const answered = await review.delivered(key, 6000);
      if (!answered) review.cancelFocus(key);  // nobody took it: it must not fire later
      const seen = answered ? await review.focusFound(key, 3000) : null;
      appLog('review', `show ${key}: tab in front, ${answered ? 'the page took the field' : 'the page did not answer'}`, {label: name.slice(0, 60), found: seen});
      return {taken: answered, went: 'tab', found: seen};
    }
    const ready = await extensionReady(server.extensionHeard);   // Why (#2536): pages are known after any browser's first tab report, including the hidden browser's.
    if (ready.waited) appLog('review', `show ${key}: waited for the extension's first check-in`, {ms: ready.waited, seen: ready.seen});
    review.queueFocus(key, name);
    let taken = await review.delivered(key, 4000), woke = false;  // the page checks in every 2 s
    if (!taken) {
      // The tab Claude opened has no panel. Wake the extension and inject into that tab; do not reload it.
      let host = '';
      try { host = new URL(String(url || '')).hostname; } catch { /* no url */ }
      appLog('review', 'extension not on the form tab: joining it', {host});
      woke = await extensionInstall.openInChrome(`chrome-extension://${server.extensionIdNow()}/wake.html`, {browser: apply.extensionBrowser()}).catch(() => false);
      appLog('review', `wake page ${woke ? 'opened' : 'did not open'}`, {browser: apply.extensionBrowser() || 'default'});
      taken = await review.delivered(key, 6000);
    }
    if (!taken) noteTabMiss(woke ? 'join_empty' : 'wake_failed');   // the step that failed, for the Technical reports (lib/tab-expect.js)
    if (!taken) review.cancelFocus(key);  // nobody took it: it must not fire later and pull Chrome forward
    const went = taken ? 'tab' : 'none';   // no page answered: the card offers to reopen the form, nothing is opened here
    appLog('review', `show ${key}: ${taken ? 'form page answered' : `no page answered, app went to: ${went}`}`, {label: name.slice(0, 60), taken: !!taken, went});
    const found = taken && name ? await review.focusFound(key, 3000) : null;
    return {taken, went, found};
  };
  const showForSession = (id, label, url, company, what, place) => {
    const item = terminals.record(String(id));
    return item?.background ? showHeldForm(item, String(label || ''), background, DEMO, what === 'check' ? what : '', placeOf(place)) : showForm(id, label, url, company);
  };
  ipcMain.handle('reviewFocus', async (_, id, label, url, company, what, place) => {
    const result = await showForSession(id, label, url, company, what, place);
    const seen = server.extensionSeen(), latest = server.latestExtension();
    return {...result, extension: seen?.version || '', latest, outdated: !!(seen?.version && latest && seen.version !== latest)};
  });
  // Why (18 Dec 2026, QA N07): a stale Jobs prompt must leave an active unconfirmed attempt for its verification drawer.
  ipcMain.handle('unapplyJob', async (_, url) => {
    if (pressedUnsure(terminals.byUrl(String(url))?.background)) return {ok: false, error: 'Verify the outcome from the application session first.'};
    const result = await pipeline.unapply(storage, String(url), {by: 'you'});
    if (result.ok && !DEMO && await background.notSent(String(url)).catch(() => false)) { leaveOut(storage, String(url)); const item = terminals.byUrl(String(url)); if (item) terminals.remove(item.id); }
    return result;
  });
  // "This wasn't submitted": only ever asked for by the user, and only from a bare Applied.
  ipcMain.handle('notSubmitted', (_, url) => {
    const job = String(url);
    appLog('applied', `not submitted: undo asked for ${job}`);
    return pipeline.notSubmitted(storage, job, {by: 'you'}).then(result => {
      appLog('applied', `not submitted: ${job} -> ${result.notion || result.error} (${result.events || 0} event(s) removed)`);
      return result;
    });
  });
  // "How did it go?" on a job: written to Notion like a stage the Gmail check found, then counted anonymously (lib/outcomes.js) if reports are on.
  ipcMain.handle('markOutcome', async (_, input) => {
    const outcome = String(input?.outcome || ''), url = String(input?.url || '');
    const stage = applicationOutcomes.STAGES[outcome];
    if (!stage || !url) return {ok: false, error: 'Unknown outcome.'};
    if (DEMO) return {ok: true, stage};
    appLog('outcome', `marked ${outcome} (${stage})`, {board: applicationOutcomes.anonymous({url, outcome})?.board || ''});
    const result = await pipeline.markOutcome(storage, url, stage, {by: 'you'});
    if (result.ok && outcome !== 'withdrawn') getRecipeReporter()?.application(applicationOutcomes.anonymous({url, outcome, appliedOn: input?.appliedOn}));
    if (result.ok && outcome !== 'withdrawn') getRecipeReporter()?.reply(String(input?.bucket || ''), outcome);   // the job's score band, to see whether the score predicts replies
    return result;
  });
  // Jobs → Board: a card moved to an outcome column (renderer/jobs-board-rules.js dropFor). The same engine step as markOutcome (the stage
  // and its 📈 event, the store's rules), without the anonymous outcome report: a move on the board can be a correction.
  ipcMain.handle('setStage', async (_, url, stage) => {
    const job = String(url || ''), to = String(stage || '');
    if (!job || !BOARD_STAGES.includes(to)) return {ok: false, error: 'That stage is set by Jobadabra, not by moving a card.'};
    const result = await pipeline.markOutcome(storage, job, to, {by: 'you'}).catch(error => ({ok: false, error: error.message}));
    appLog('outcome', `moved on the board to ${to}: ${result.ok ? 'saved' : result.error || 'failed'}`, {by: 'you'});
    return result;
  });
  ipcMain.handle('claudeReady', () => apply.claudeReady(storage));
  // Settings → Application assistant: the old job-site password, for accounts made before 10 Oct 2026 (each new account has its own, in Credentials). Never made here on a Mac
  // where none exists; Copy puts it on the clipboard through the engine, never printed.
  ipcMain.handle('sitePassword', async (_, action) => {
    if (DEMO) return {ok: true, password: 'Maple-Rocket-42'};
    if (process.platform === 'darwin' && !sitePassword.read()) return {ok: false, error: 'No shared password: every account made by Jobadabra has its own. Show it in Credentials.'};
    if (action === 'show' && sitePassword.read()) return {ok: true, password: sitePassword.read()};
    const code = await sitePassword.runFor(action, args => pipeline.run(storage, args).then(done => done.code));
    appLog('apply', `job-site password ${action === 'show' ? 'shown' : 'copied'}`, {ok: code === 0});
    if (code !== 0) return {ok: false, error: 'The password could not be made or read.'};
    return {ok: true, copied: true, password: action === 'show' ? sitePassword.read() : null};
  });
  // Settings → Credentials: the sites' accounts from the Keychain (attributes only), and one password when you press Show or Copy.
  ipcMain.handle('credentials', () => (DEMO ? {ok: true, rows: [{host: 'career2.successfactors.eu', email: 'you@example.com', job: 'https://jobs.migros.ch/x', created: '2026-10-08T11:54:02Z', state: 'confirmed', companies: ['Migros', 'Coop', 'Glacier Labs']}, {host: 'jobs.old-example.com', key: 'unassigned:jobs.old-example.com', unassigned: true, email: '', job: '', created: '2026-09-28T00:36:03Z'}]} : (list => ({...list, rows: withCompanies(withAccounts(list.rows, storage.settings().siteAccounts), review.allStates(), terminals.list())}))(credentials.list())));
  ipcMain.handle('credentialReveal', (_, host, why) => {
    const password = DEMO ? 'Maple-Rocket-42' : credentials.reveal(host);
    appLog('apply', `credential ${why === 'copy' ? 'copied' : 'shown'}`, {host: String(host || '').slice(0, 120), found: !!password});   // which site, never the password
    return password ? {ok: true, password} : {ok: false, error: 'Not in the Keychain any more.'};
  });
  // Delete: the site's password item, and the app's record of an account there (the next sign-in or sign-up page starts fresh). Logged: the host, never a secret.
  ipcMain.handle('credentialDelete', (_, host) => {
    if (DEMO) return {ok: true};
    const gone = credentials.forget(host);
    if (gone) storage.saveSettings({siteAccounts: withoutHost(storage.settings().siteAccounts, host)});
    appLog('apply', 'credential deleted', {host: String(host || '').slice(0, 120), ok: gone});
    return gone ? {ok: true} : {ok: false, error: 'It could not be deleted (not in the Keychain any more?).'};
  });
  // Assign: an account from before profiles (listed "not assigned") becomes this profile's; the old item goes only after the new one reads back equal. Logged: the host, never a secret.
  ipcMain.handle('credentialAssign', (_, key) => {
    const host = String(key || '').startsWith(credentials.UNASSIGNED) ? String(key).slice(credentials.UNASSIGNED.length) : '';
    if (DEMO) return {ok: true};
    const result = host ? profileAccounts.assign(host) : 'failed';
    appLog('apply', 'credential assigned to this profile', {host: host.slice(0, 120), result});
    return result === 'moved' ? {ok: true} : {ok: false, error: result === 'kept' ? 'This profile already has a different password for that site: both stay. Delete the one you do not need.' : 'It could not be moved (not in the Keychain any more?).'};
  });
  ipcMain.handle('claudePrereqs', async () => ({...apply.claudePrereqs(), inApp: await terminals.available()}));
  // Gmail and Calendar (read-only): replies and interviews, and sign-up confirmation emails for Apply with Claude.
  // The token lives in the Keychain, where the Python side (src/sources/google.py) reads it.
  // One Gmail check shared by every view (lib/shared-check.js): Settings' overview and the Gmail card ask at once.
  const googleStatus = sharedCheck(async () => {
    const {stdout} = await pipeline.run(storage, ['src.sources.google', 'status']);
    return JSON.parse(stdout.trim().split('\n').pop());  // unreadable: throws, so it isn't kept and is retried
  });
  ipcMain.handle('googleStatus', async () => {
    // Demo mode: the fictional user's account. The real check reads this Mac's Google sign-in (the Keychain, not the
    // demo folder), which put the owner's own address into the reference screenshots.
    // JOBADABRA_DEMO_GOOGLE=off shows the disconnected states (the state viewer, e2e/mail-states.mjs).
    if (DEMO) return process.env.JOBADABRA_DEMO_GOOGLE === 'off' ? {connected: false} : {connected: true, email: 'alex.morgan@example.com'};
    try { return await googleStatus(); } catch { return {connected: false}; }
  });
  registerGoogleConnect({ipcMain, gate: () => needsNotion('gmail'), dark: () => nativeTheme.shouldUseDarkColors, run: (args, onLine, opts) => pipeline.run(storage, args, onLine, {}, opts), done: ({code, lines}) => {
    googleStatus.forget();   // the next status asks again, so the new account shows at once
    // Always on: the new sign-in goes to the GitHub repo too, so the Gmail check there can use it.
    if (code === 0 && cloud()) github.updateRepo(storage).catch(error => log(`Google sign-in not sent to GitHub: ${error.message}`));
    // Why (owner, 3 Dec 2026, a Windows tester's Connect Google failed with no trace): the engine's last lines go to the app log (where it looked for the Google app), the home folder as ~.
    if (code !== 0) appLog('google', 'connect failed', {code, lines: googleFailLines(lines)});
  }});
  // Settings → Connections → ⋯ → Disconnect Gmail (owner, 7 Oct 2026): revoked at Google, forgotten in the Keychain and, with
  // Always on, in the GitHub repo. Logged: what was asked and what each step did, never the token.
  ipcMain.handle('googleDisconnect', async () => {
    if (DEMO) return {ok: false, error: 'Demo mode: the sign-in is not changed.'};
    const {code, stdout} = await pipeline.run(storage, ['src.sources.google', 'disconnect']);
    let result = {};
    try { result = JSON.parse(String(stdout).trim().split('\n').pop()); } catch {}
    googleStatus.forget();
    let inRepo = false;
    if (code === 0 && cloud()) inRepo = await github.removeRepoSecrets(storage, [...Object.keys(GOOGLE_KEYCHAIN), ...Object.keys(GOOGLE_SCOPES_KEYCHAIN)]).catch(error => { appLog('connections', 'Gmail secrets not removed from GitHub', {error: error.message}); return 'failed'; });
    appLog('connections', 'Gmail disconnected', {from: 'settings', code, revoked: !!result.revoked, wasConnected: !!result.was_connected, github: inRepo});
    return code === 0 && result.ok ? {ok: true, revoked: !!result.revoked, github: inRepo} : {ok: false, error: 'Gmail could not be disconnected: try again'};
  });
  registerGmailHandlers({DEMO, ipcMain, pipeline, storage, appLog, cloud, github});   // Settings → Gmail: Connect through Truto in the browser (lib/gmail-imap-handlers.js, lib/gmail-truto.js)
  ipcMain.handle('openTabs', () => server.openTabs());
  let liveAt = 0, liveList = [];
  const liveTabs = async () => { if (Date.now() - liveAt > 1500) { liveList = await listTabs(); liveAt = Date.now(); } return liveList; };   // the poll runs every 2 s: one scripting call each
  // Which sessions' forms are still open in Chrome, by the extension's own tab report. `known` is false while the
  // extension has not checked in lately: then nothing can be said about a closed tab, so the page says nothing.
  let lastFormsOpen = '';
  ipcMain.handle('formsOpen', async () => {
    if (DEMO) return demoFormsOpen(JSON.parse(fs.readFileSync(demoPath(here, 'review.json'), 'utf8')), storage.settings());   // the demo's forms, as Chrome would report them (lib/demo.js)
    const heard = server.extensionHeard(), known = !!heard && Date.now() - heard.at < 90 * 1000;   // Why (#2536): openTabs pools hidden and Chrome reports, so either keeps form knowledge alive.
    if (!known) return unheardForms(listenState());   // linkOff: our socket is not open, so no report can come (lib/server-listen.js)
    // A session whose own tab we know is open while that tab exists; for the others, a tab that looks like its form says open, nothing says closed.
    // Open is proved two ways, each exact: a tab in the extension's report naming the session in its address, or in Chrome's own list right now
    // (Mac scripting, read at each check, so a screen opened after a restart never waits for the extension's next 30 s report).
    const sessions = terminals.list(), byLook = sessionsNamedIn(sessions, server.openTabs());
    for (const id of sessionsWithTab(sessions, DEMO ? [] : await liveTabs(), sessionId => review.tabOf(sessionId))) byLook.add(id);
    const {ids, unsure} = review.formStates(sessions.map(session => session.id), byLook);
    const line = `${ids.join(',') || 'none'}${unsure.length ? ` (not known: ${unsure.join(',')})` : ''}`;
    if (line !== lastFormsOpen) { lastFormsOpen = line; appLog('review', `forms open in Chrome: ${line}`, {sessions: sessions.length}); }   // who is open, when it changed
    const paused = review.pausedSessions(sessions);   // Chrome paused the tab while its fill or a Use runs
    return {known, ids, unsure, ...(paused.length ? {paused} : {})};
  });
  // latest + note: the pages show one wording for a stale copy (server.staleExtension), the same sentence the app
  // records with a failed fill.
  ipcMain.handle('extensionSeen', () => {
    const seen = server.extensionSeen();
    if (!seen) return null;
    const latest = server.latestExtension();
    return {...seen, latest, note: server.staleExtension(seen.version, latest)};
  });
  // A failed Notion read is reported (not an empty list), so the section says why instead of disappearing.
  // The two drawers (lib/question-lists.js openShown); demo: Your details items from demoDetailsReview, the reusable questions from openQuestions, the saved
  // answers that are no learning from demoNotLearned.
  useSavedFacts(savedFactsFor);   // a question a saved line answers is not asked (lib/ask-sources.js)
  ipcMain.handle('openQuestions', () => (DEMO ? Promise.resolve({details: storage.settings().demoDetailsReview || [], learned: storage.settings().openQuestions || [], letter: storage.settings().demoLetterSetup || null,
    hidden: storage.settings().hiddenQuestions || [], notLearned: storage.settings().demoNotLearned || []}) : questionLists.openShown(storage))
    .then(({details, learned, letter = null, hidden, dismissed = {}, consent = 0, fromDetails = 0, notLearned = [], salaryFacts = []}) => ({ok: true, details, learned, letter, hidden, dismissed, consent, fromDetails, notLearned, salaryFacts}),
      error => ({ok: false, error: error.message, details: [], learned: [], letter: null, hidden: [], notLearned: []})));
  registerLearnedSources({ipcMain, storage, DEMO});   // What we learned: each record's evidence, own words and uses
  ipcMain.handle('jobQuestions', (_, url) => questionLists.jobQuestions(storage, url));
  ipcMain.handle('jobQuestionOnly', (_, question) => (DEMO ? {ok: true} : needsNotion('profile') || questionLists.onlyThisJob(storage, String(question || '')).catch(error => ({ok: false, error: error.message}))));
  // mark: the kind the window drew it with ({kind, options, list}), written with the first answer of a question that had none (lib/questions.js answer).
  // options.also: the keys of the other wordings of the same question (one item in the queue, renderer/question-filter.js): they get the same answer.
  // A Your details item of the queue (lib/details-review.js) is answered into its section or Profile line.
  ipcMain.handle('answerQuestion', (_, questionKey, answer, mark, options) => needsNotion('profile') || answerKey(storage, questionKey, answer,
    {mark: mark && typeof mark === 'object' ? mark : null, also: Array.isArray(options?.also) ? options.also.map(String).slice(0, 20) : [], ai: claudeAi(storage)})
    .then(said => { if (said?.ok !== false) featureUsed('questions'); return said; }).catch(error => ({ok: false, error: `Notion: ${error.message}`})));
  // A drawer's "Dismiss this question" (on: true) and its "Bring back" (lib/question-dismissed.js): the one state the lists read.
  ipcMain.handle('dismissQuestion', (_, questionKey, question, on) => (DEMO ? {ok: true} : on ? questionDismissed.dismiss(storage, String(questionKey || ''), question) : questionDismissed.bringBack(storage, String(questionKey || ''))));
  // A session's ❓ fact, answered with one tick on the session page: saved to its home (Your details or the standard answers page, lib/answer-home.js).
  // `session`: the closed form it was asked on. A permit question that names no place is answered for that form alone (lib/placeless-permits.js, A86).
  ipcMain.handle('rememberAnswer', async (_, question, answer, session = '') => {
    if (DEMO) return {ok: true};
    try { return answeredHere(storage, keptFormsFor(storage), question, answer, session) || await (needsNotion('profile') || questions.remember(storage, question, answer, undefined, {ai: claudeAi(storage), place: placeOne})); }
    catch (error) { return {ok: false, error: `Notion: ${error.message}`}; }
  });
  // An answer typed in the drawer, after it went into the page: saved for next time by the app's own verdict on the question, else kept with its application (lib/answer-keeping.js; owner, 22 Dec 2026).
  ipcMain.handle('keepAnswer', async (_, question, answer, session = '') => {
    if (DEMO) return {ok: true, saved: false};
    try {
      const here = answeredHere(storage, keptFormsFor(storage), String(question || ''), answer, String(session || ''));
      if (here) return {...here, saved: false};
      return await keepAnswer(storage, String(question || ''), answer, String(session || ''), {judge: asked => judgeOne(storage, asked, claudeAi(storage)), remember: (...args) => Promise.resolve(needsNotion('profile') || questions.remember(...args)), forms: keptFormsFor(storage), log: appLog, options: {ai: claudeAi(storage), place: placeOne},
        declare: (where, asked, said) => (needsNotion('profile') ? Promise.resolve({kind: 'none'}) : declarations.remember(where, asked, said, {ai: claudeAi(where)}))});
    } catch (error) { return {ok: false, error: `Notion: ${error.message}`}; }
  });
  // Saved keys as dots plus their last 4 characters, so Settings can show which key is stored (never the key).
  ipcMain.handle('secretHints', () => ownSecretHints(storage));   // not Free AI's token in the same slot (lib/secrets.js; review of #3014)
  /** One job's tailored CV and cover letter for the schedule (lib/scheduled-apply.js). -> {ok, letter} or {ok: false, error, refused?}; `refused`: no AI, no credit or the trial is over, so no other job would do better. */
  const tailorFor = async job => {
    const blocked = aiNeeded() || await allowanceBlock();
    return blocked ? {...blocked, ok: false, refused: true} : finishJob(job, named(job));
  };
  return {showForm: showForSession, applyBatch, tailorFor};   // showForm: the browser handlers (lib/browser-handlers.js) show a job's form tab through it; applyBatch: the schedule (lib/background-handlers.js)
}
