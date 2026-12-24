// Ready to send and Apply for me: starts an Apply batch by itself at the chosen times while the app is open (plan docs/superpowers/plans/2026-12-13-scheduled-apply.md).
// It only picks the jobs and the moment. The batch goes through the Apply button's own path (lib/apply-handlers.js applyBatch): its gates, kit drafting, hidden browser and Submit gate.
// Before a batch it prepares the pool: each candidate goes through Apply readiness (lib/apply-readiness.js: its kit, then one read of its form that fills nothing), and only then is it picked.
// Then its CV and cover letter are tailored (owner, 13 Dec 2026: "Yes, prepare ahead", "Every job it will send"): between the runs `ahead` keeps up to 3 jobs checked and tailored, so a run starts at once; what is missing at a run is
// made then. A job without both is never in a batch, here or on our servers (`finished`): it waits for a later run.
// Invariants: off unless the person chose a time; Ready to send always starts mode 'fill', which never submits; Apply for me starts only while Settings holds a confirmed Full automation, and takes only a form
// the check found fully ready (no captcha, sign-in or account, every required question answered from saved details: renderer/apply-triage-mode.js 'auto'); not checked = not taken; Strong matches
// only, never a LinkedIn job, never a job the schedule already took; at most one run per chosen time and only for a time of today, so on the free plan a day never has more runs than times; a time is marked used before
// its run starts, so a crash never repeats it. On Pro, once the person said yes to it (`settings.applyAll`), Apply for me has no daily limit (owner, 24 Dec 2026: "for users being Pro, there should be no limit"): when a run's forms are done the
// next 3 follow by themselves the same day, until no job is ready, one run starts nothing, or the AI credit is gone; every other rule above holds for each of them. Guard: test/guards/safety/scheduled-apply.test.js.
import * as pipeline from './pipeline.js';
import * as terminals from './terminals.js';
import {startable} from './apply.js';
import {pausedNow} from './ai-paused.js';
import {inUse} from './ai-needed.js';
import {readinessOf} from './apply-readiness-registry.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import {onBrowserReady} from './background-browser-download.js';
import {APPLY_HOURS, cadence} from './cadence.js';
import {cloudRunsOf} from './cloud-runs.js';
import {log as appLog} from './log.js';
import {tellWindow} from './server-hooks.js';
import {createScheduledReport} from './scheduled-report.js';
import {noteReads, splitUnread} from './scheduled-unread.js';
import {isTwin} from './twin.js';
import {networkUp} from './network-up.js';
import {linkedinAddress, readableAddress} from './submit-proof.js';
import {applyOf} from '../renderer/apply-settings-model.js';
import {splitBatch} from '../renderer/apply-split.js';
import {postingGone} from '../renderer/open-to-apply.js';
import {sameJob} from '../renderer/same-job.js';

// Why (13 Dec 2026, owner): 3 jobs a run, 70 or more, Ready to send keeps at most 3 forms waiting. 70 is the Jobs screen's Strong match (renderer/jobs-view.js STRONG_FIT; a test ties them).
export const PER_RUN = 3, MIN_FIT = 70;
// Why (13 Dec 2026, owner: "Apply for me should go only for jobs that has apply readiness as 100%"): a new check drafts a kit (AI credit) and opens a form, so a run makes at most this many; a stored check is free.
export const MAX_CHECKS = 8;
// Why (13 Dec 2026): a tailoring costs about $0.05 of AI and 1-2 minutes, so for one time of the day at most this many are made: the 3 jobs and one more when one fails. Checks and tailorings made ahead count for that time's run.
export const MAX_TAILORS = 4;
const AHEAD_MS = 60 * 60 * 1000;   // with fewer than 3 jobs ready, the list is looked at again after this long (a search may have added some)
/** A job a schedule may send: its own tailored CV and cover letter are there (lib/job-flags.js). Pure. */
export const finished = job => !!job.tailored && !job.retailor && !!job.letter;   // a template CV whose cause is gone is tailored again first (lib/cv.js staleTemplate)
const MODES = {apply: 'auto', ready: 'fill'};   // in this order: when both are due, Apply for me takes the best jobs first
/** The list a job goes to when its form could not be read: `gone` (a closed posting), `later` (the next run tries it) when the form was never really opened, else `unread` (tried again some days later: lib/scheduled-unread.js). Pure. */
const shelfOf = read => (postingGone(read) ? 'gone' : NOT_TRIED.has(read.why) || read.opened === false ? 'later' : 'unread');   // `opened` false: the tab never came, twice, on a busy computer
const KEEP_TAKEN = 500, TICK_MS = 10 * 60 * 1000, LOOK_MS = 5000, WIDE_READ = 5000;
const SERVER = new Set(['filled_on_server', 'server_needs_you']);   // a form our server filled (lib/cloud-runs.js) waits for the person too   // words-ok: our own reason ids
const FILLING = new Set(['queued', 'preflight', 'filling', 'ready_for_review']);   // a form on its way to the person, or waiting for them; one already handed over does not block the next run

const NOT_TRIED = new Set(['noBrowser', 'busy', 'notStarted', 'offline']);   // why a form was never opened (lib/background-apply-controller.js cannotRead)

const saved = settings => settings.scheduledApply || {};
/** Whether `kind` is on: a time is chosen, and for Ready to send (on by default) the person was told what it does (`readyToldAt`: the setup's last step, or the one notice: after the update, or before the row saves a time). Pure. */
export const isOn = (settings, kind) => !!cadence(settings)[kind] && (kind !== 'ready' || !!settings.readyToldAt);
const slotsOf = (settings, kind, day) => (APPLY_HOURS[cadence(settings)[kind]] || []).map(hour => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour).getTime());

/** The time of today that is due and not yet used for `kind` ('ready' | 'apply'), in ms, or null. Two missed times give one run. A schedule just turned on has no mark yet (`since`), so it waits for its next time. Pure. */
export function dueSlot(settings, kind, now = Date.now()) {
  const since = Date.parse(saved(settings)[kind]?.since);
  if (!settings.setupDone || !Number.isFinite(since)) return null;
  const passed = slotsOf(settings, kind, new Date(now)).filter(at => at <= now && at > since);
  return passed.length ? Math.max(...passed) : null;
}

/** When `kind` runs next (ms): now when a time is due, else its next time; null when off or not set up. Pure. */
export function nextApplyAt(settings, kind, now = Date.now()) {
  if (!settings.setupDone || !isOn(settings, kind)) return null;
  const today = new Date(now), tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  return dueSlot(settings, kind, now) ?? [...slotsOf(settings, kind, today), ...slotsOf(settings, kind, tomorrow)].find(at => at > now) ?? null;
}

/** The jobs a scheduled run may take from the list: scored 70 or more, not LinkedIn, not taken before, not one the person said "It was not sent" about, no application open, its posting not found closed, and startable (lib/apply.js). The ones already tailored first, then the best score; the ones whose check or tailoring failed last time (`later`) after the others. Pure. */
export const mayTake = (jobs, {taken = [], later = [], open = () => false, allowIneligible = false} = {}) => {
  const before = new Set(taken), last = new Set(later);
  return jobs.filter(job => startable(job, {allowIneligible}) && (job.fit ?? -1) >= MIN_FIT && readableAddress(job.url) && !linkedinAddress(job.url) && !job.notSent && !before.has(job.url) && !open(job.url)).sort((a, b) => last.has(a.url) - last.has(b.url) || finished(b) - finished(a) || b.fit - a.fit);
};

/** The person said yes to Apply for me without a daily limit (renderer/pages/schedule-apply.js). It counts only while they are on Pro. Pure. */
export const saidAll = settings => settings.applyAll?.answer === 'yes';
const AT_WORK = new Set([...FILLING, 'waiting_to_submit', 'submitting']);
const dayOf = ms => new Date(ms).toDateString();

/** How many jobs this run may start: 3, less the forms Ready to send already holds for the person. Pure. */
export const roomFor = (kind, sessions) => (kind === 'ready'
  ? Math.max(0, PER_RUN - sessions.filter(item => item.background?.mode === 'fill' && !item.outcome && (FILLING.has(item.background.state) || SERVER.has(item.background.reason))).length) : PER_RUN);

/** The split groups a run may take. Apply for me: fully ready forms only. Ready to send: forms that need the person, and the fully ready ones too unless Apply for me is there to send them. Pure. */
export const groupsFor = (kind, settings) => (kind === 'apply' ? ['auto'] : cadence(settings).apply && applyOf(settings).autoConfirmedAt ? ['fill'] : ['auto', 'fill']);

/** The jobs the next run of `kind` could take as they are: an application written, a tailored CV and letter, and a stored check in the run's groups. Nothing is drafted, read or saved. `except`: links another run has; `onWait(job)` hears each job that only lacks its CV or letter, as long as the run had a place for it. (lib/cloud-runs.js) */
export async function prepared(storage, kind, jobs, {except = new Set(), onWait = () => {}, sessions = terminals, readiness = readinessOf(storage)} = {}) {
  const settings = storage.settings(), {allowIneligible, autoConfirmedAt} = applyOf(settings), mine = saved(settings), n = roomFor(kind, sessions.list()), found = [], waiting = [];
  if (!readiness || (kind === 'apply' && !autoConfirmedAt)) return found;
  for (const job of mayTake(jobs, {taken: [...(mine.taken || []), ...splitUnread(settings).held, ...except], later: mine.later, open: url => !!sessions.byUrl(url), allowIneligible})) {
    if (found.length >= n) break;
    if (!finished(job) && found.length + waiting.length >= n) continue;   // enough wait already: only a job that can go still matters
    const read = await readiness.storedCheck(job).catch(() => null);
    if (!read || read.unreadable) continue;
    const split = splitBatch([job], () => read, {allowIneligible});
    if (!groupsFor(kind, settings).some(group => split[group].length)) continue;
    (finished(job) ? found : waiting).push(job);   // nothing is tailored on our servers: the job waits for this computer
  }
  waiting.slice(0, n - found.length).forEach(onWait);   // said for the places left over: a job that waits never takes the place of one that can go (Gitar on #4708)
  return found;
}
/** Both schedules leave this job out from now on: the person said its pressed Submit did not arrive, so the next application is theirs to start. */
export function leaveOut(storage, url) {
  const mine = saved(storage.settings()), add = (list = []) => (list.includes(url) ? list : [...list, url].slice(-KEEP_TAKEN));
  storage.saveSettings({scheduledApply: {...mine, taken: add(mine.taken), notSent: add(mine.notSent)}});   // notSent: lib/job-flags.js marks the job with it
}
/** Neither schedule starts this job by itself from now on; the person still can. Undo of Dismiss job uses it alone: that job is back in their list, not cancelled. */
export function offSchedules(storage, url) {
  const mine = saved(storage.settings()), taken = mine.taken || [];
  if (!taken.includes(url)) storage.saveSettings({scheduledApply: {...mine, taken: [...taken, url].slice(-KEEP_TAKEN)}});
}
/** The person cancelled this job's application: neither schedule starts it again by itself (14 Dec 2026: its stage goes back to Kit ready, so the next run could have sent what they had just stopped). Applying to it themselves still works. */
export function skipCancelled(storage, url) {
  const mine = saved(storage.settings()), add = (list = []) => (list.includes(url) ? list : [...list, url].slice(-KEEP_TAKEN));
  storage.saveSettings({scheduledApply: {...mine, taken: add(mine.taken), cancelled: add(mine.cancelled)}});   // cancelled: the person's own cancels only (`taken` also holds what a run started); lib/job-flags.js marks the job with it
}
/**
 * A session's change (lib/session-handlers.js watchSessions hears every one): an application open on a job ends that job's cancelled mark, so when it ends the job stands where its check puts it.
 * Every way in creates its session in lib/terminals.js (Apply, a batch, a schedule, Continue, our servers); a form check creates none, so it never brings a cancelled job back.
 * `startedSince`: applied to since the update, for the one pass over older cancels (lib/old-cancels.js), which would read the job's earlier cancelled run. Review of #5059.
 */
export function appliedAgain(storage, session) {
  if (!session?.url || session.removed || session.outcome || session.cancelling || session.kind === 'read') return;
  const mine = saved(storage.settings()), {cancelled = [], startedSince = [], taken = [], cancelsRead} = mine, isIt = url => sameJob(url, session.url);
  const marked = cancelled.some(isIt), noted = cancelsRead ? [] : taken.filter(url => isIt(url) && !startedSince.includes(url));
  if (marked || noted.length) storage.saveSettings({scheduledApply: {...mine, cancelled: cancelled.filter(url => !isIt(url)), ...(cancelsRead ? {} : {startedSince: [...startedSince, ...noted]})}});
}
/** What a run on our servers changes in the schedule: `used` = this run's time is taken and its jobs are not picked again, `again` = these may be. */
export const cloudMarks = (storage, clock = Date.now) => {
  const write = patch => storage.saveSettings({scheduledApply: {...saved(storage.settings()), ...patch}}), taken = () => saved(storage.settings()).taken || [];
  // Only the run's own time is used: a later time of the day that is due as well still runs here.
  const passed = (kind, slot) => { const since = Date.parse(saved(storage.settings())[kind]?.since); return slot <= clock() && Number.isFinite(since) && since < slot ? {[kind]: {since: new Date(slot).toISOString()}} : {}; };
  return {used: (kind, slot, urls) => write({...passed(kind, slot), taken: [...taken(), ...urls].slice(-KEEP_TAKEN)}),
    again: urls => { if (urls.length) write({taken: taken().filter(url => !urls.includes(url))}); }};
};

/** -> {check(), look()}: `check` is one look at both schedules, never two at once, never throws; `look` reports a run whose forms are done (lib/scheduled-report.js). `applyBatch(options, {list})` is the Apply button's path, `tailor(job)` -> {ok, letter, refused} makes one job's CV and letter; `ahead` prepares the next run's jobs; the rest is injectable for tests. */
export function createScheduledApply(storage, {applyBatch, tailor = async () => ({ok: false, refused: true}), list = pipeline.jobs, sessions = terminals, readiness = () => readinessOf(storage), canQueue = (...args) => backgroundApplyFor(storage).canQueue(...args), canRead = () => backgroundApplyFor(storage).canRead(), browserMissing = () => backgroundApplyFor(storage).cannotRead() === 'noBrowser', cloud = () => cloudRunsOf(storage), clock = Date.now, online = networkUp, log = appLog,
  // One row in this Mac's run history: Recent activity shows it, and lib/app-notify.js announces it like any finished run.
  tellWaits = (kind, tally = {waits: 1}) => { const at = new Date(clock()).toISOString(); pipeline.saveRuns(storage, [{id: clock(), kind: kind === 'apply' ? 'applyForMe' : 'readyToSend', trigger: 'schedule', where: 'mac', startedAt: at, endedAt: at, ok: true, tally}, ...pipeline.runs(storage)]); },
  askBrowser = () => tellWindow('scheduleBrowser', {}),
  pro = () => false,
  report = createScheduledReport(storage, {list, sessions, clock, log})}) {
  const save = (name, value) => storage.saveSettings({scheduledApply: {...saved(storage.settings()), [name]: value}});
  const remember = (name, urls) => { if (urls.length) storage.saveSettings({scheduledApply: {...saved(storage.settings()), [name]: [...(saved(storage.settings())[name] || []), ...urls].slice(-KEEP_TAKEN)}}); };
  let busy = false;

  // One job's check with its questions matched, or null when there is none now. `fresh`: whether a new one may be made (the hidden browser reads no form while it fills or sends one).
  async function checkOf(step, job, fresh) {
    if (!fresh) return {read: await step.storedCheck(job)};
    const done = await step.checkOne(job, {notices: 'none', schedule: true});
    if (done.kit?.refused === true || done.cancelled) return {stop: true, read: null};   // no AI, no credit, Stop: no other job would do better
    // Why (13 Dec 2026, seen in the practice app): with no application written (its posting could not be read) the batch cannot start the job, however simple its form is: three of them on top of the list started nothing at every run.
    if (done.kit?.ok === false) return {read: null, made: true};
    return {read: done.check, made: !done.stored};
  }

  // The job's own CV and letter. -> 'ready' | 'untailored' (this job failed) | 'refused' (no AI, no credit: no other job would do better).
  async function tailored(job) {
    const made = await tailor(job).catch(error => ({ok: false, error: String(error?.message || error)}));
    if (made.ok && made.letter) return 'ready';
    log('apply', 'scheduled job not tailored', {code: job.code, refused: !!made.refused, cv: !!made.ok, error: String(made.error || '').slice(0, 200)});
    return made.refused ? 'refused' : 'untailored';
  }

  // One candidate through its check and its tailoring. `spend` counts what was made. -> 'ready' | 'no' (its form is not for this run) | 'later' | 'unread' | 'gone' | 'untailored' | 'refused' (no AI for a CV) | 'stop'.
  async function place(job, {step, fresh, groups, allowIneligible, spend, until}) {
    const {read, made, stop} = await checkOf(step, job, fresh).catch(error => { log('apply', 'scheduled check failed', {error: String(error?.message || error).slice(0, 200)}); return {read: null, made: fresh}; });
    report.step();
    if (stop) return 'stop';
    // Why (20 Dec 2026, both reviews of #4976): the network was lost under this check, so the form was never tried. It uses up no check, the job keeps its place, and the pool ends here: the next form would fail the same way.
    if (made && read?.why === 'offline') { spend.offline = true; return 'stop'; }
    if (made) { spend.checks++; if (!read) spend.lost++; }
    if (!read) return fresh ? 'later' : 'no';   // Why (13 Dec 2026, Gitar on #4646): an AI error or no answer may work next time, so the job goes to `later`, behind the others, and never uses up the checks of every run, prepared ahead or not
    if (read.unreadable) return shelfOf(read);
    spend.read.push(job.url);
    const split = splitBatch([job], () => read, {allowIneligible});
    if (!groups.some(group => split[group].length)) return 'no';
    if (finished(job)) return 'ready';
    if (until()) return 'stop';
    spend.tailors++;
    const cv = await tailored(job);
    report.step();
    return cv;
  }

  /** The pool: the best candidates whose form check puts them in one of `groups`, each with its tailored CV and letter, at most `n`. `spent`: what was made ahead for this time; `until`: stop between two jobs. -> {ready: Set of links, checks, tailors, lost (new checks with no answer), offline (a check lost the network), untailored}. */
  async function pool(jobs, {n, groups, allowIneligible, spent, until = () => false}) {
    const step = readiness(), found = {ready: [], later: [], unread: [], gone: [], untailored: []}, spend = {checks: spent?.checks || 0, tailors: spent?.tailors || 0, lost: 0, offline: false, read: []}, fresh = canRead();
    const mayCheck = () => fresh && spend.checks < MAX_CHECKS, checks = mayCheck();
    for (const job of step ? jobs : []) {
      if (found.ready.length >= n || until()) break;
      // Why (the owner's app.log, 18 and 20 Dec 2026, via coordinator 27): the limits end what is new, never the run. With all 8 checks made ahead the run looked at no job at all, so the 3 prepared for it were not sent.
      if (fresh && !mayCheck() && !job.apply_readiness) continue;   // no stored check on its row: not worth a store call
      if (!finished(job) && spend.tailors >= MAX_TAILORS) continue;   // it cannot get its CV and letter now, so no check is spent on it; a later job that has them still goes
      const verdict = await place(job, {step, fresh: mayCheck(), groups, allowIneligible, spend, until});
      if (verdict === 'stop') break;
      if (verdict === 'refused') { found.untailored.push(job.url); break; }
      found[verdict]?.push(job.url);
      if (verdict === 'untailored') found.later.push(job.url);
    }
    noteReads(storage, {unread: found.unread, gone: found.gone, read: spend.read}, clock());
    if (checks && step) save('later', found.later); else remember('later', found.later);
    const counts = {checks: spend.checks, tailors: spend.tailors, lost: spend.lost, offline: spend.offline, untailored: found.untailored.length};
    log('apply', 'scheduled pool', {candidates: jobs.length, ready: found.ready.length, unread: found.unread.length, failed: found.later.length, ...counts, storedOnly: !fresh});
    return {ready: new Set(found.ready), ...counts};
  }

  // Whether `kind` may start a batch now, and for how many jobs. -> {n} or {why}.
  async function mayRun(kind) {
    const {autoConfirmedAt} = applyOf(storage.settings());
    // Read at the run, not when the row was turned on: switching Full automation off stops the next run.
    if (kind === 'apply' && !autoConfirmedAt) return {why: 'Full automation is not confirmed'};
    // Why (17 Dec 2026, the owner's bug via coordinator 27): a run with the AI known paused could only fail, form after form; it is skipped with that reason, before any kit or check asks the AI.
    const held = pausedNow(storage.settings(), inUse(storage.settings()), clock());
    if (held) return {why: `the AI in use is paused (${held.engine}: ${held.reason})`};
    const n = roomFor(kind, sessions.list());
    if (!n) return {why: 'forms still wait for the person'};
    const can = await canQueue(MODES[kind], {autoConfirmedAt: kind === 'apply' ? autoConfirmedAt : '', chosenAt: new Date(clock()).toISOString()}, []);
    return can.ok ? {n} : {why: can.error};   // before any kit is drafted: a batch that cannot start prepares nothing
  }

  // The candidates of `kind` through the pool. -> the pool's answer, with the `candidates`.
  async function prepare(kind, n, options) {
    const settings = storage.settings(), {allowIneligible} = applyOf(settings), mine = saved(settings), {held, again} = splitUnread(settings, clock()), {jobs} = await list(storage, WIDE_READ);
    const candidates = mayTake(jobs, {taken: [...(mine.taken || []), ...held], later: [...(mine.later || []), ...again], open: url => !!sessions.byUrl(url), allowIneligible});
    return {candidates, ...await pool(candidates, {n, groups: groupsFor(kind, settings), allowIneligible, ...options})};
  }
  // What was already made ahead for the time `slot` of `kind`.
  const madeFor = (kind, slot) => { const {ahead: book} = saved(storage.settings()); return book?.kind === kind && book.slot === slot ? book : undefined; };

  // -> 'offline' when the network was lost and nothing started: its time is not used.
  async function run(kind, slot) {
    const {n, why} = await mayRun(kind);
    if (!n) return log('apply', 'scheduled run skipped', {kind, why});
    const {ready, candidates, untailored, checks, tailors, lost, offline} = await prepare(kind, n, {spent: madeFor(kind, slot)});
    if (offline || !ready.size && !(await online())) {   // what was made still counts for this time; a check with no answer is made again. A job found ready before the loss is sent then too, not into a dead network
      save('ahead', {kind, slot, at: clock(), checks: checks - lost, tailors, full: false});
      log('apply', 'scheduled run waits', {kind, why: 'the network was lost'});
      return 'offline';
    }
    if (!ready.size && untailored) sayOnce('tailorSaid', () => tellWaits(kind, {untailored}));
    const chosen = candidates.filter(job => ready.has(job.url)), mark = report.expect(kind, chosen);   // before the batch: its first form may end before the batch answers
    if (!ready.size) { report.began(mark, []); return log('apply', 'scheduled run: no job is ready', {kind}); }
    const only = async store => { const read = await list(store, WIDE_READ); return {...read, jobs: read.jobs.filter(job => ready.has(job.url) && finished(job))}; };   // read again: a CV or letter deleted meanwhile keeps its job out
    let result = null, started = [];
    try {
      result = await applyBatch({mode: 'settings', pick: MODES[kind], n: ready.size}, {list: only});
      started = (result?.outcomes || []).filter(item => item.status === 'started').map(item => item.url);
    } finally { report.began(mark, started); }
    remember('taken', started);
    remember('later', [...ready].filter(url => !started.includes(url)));   // it did not start: the others go first next time
    log('apply', 'scheduled run', {kind, started: started.length, ok: result?.ok === true});
    return started.length;
  }

  // Recent activity says once a day that a run did not start, also after a restart.
  function sayOnce(mark, tell) {
    const day = new Date(clock()).toDateString();
    if (saved(storage.settings())[mark] === day) return;
    save(mark, day);
    tell();
  }

  // Whether a due run waits, its time kept: no browser yet, or no network.
  async function waits(kind) {
    // Why (13 Dec 2026, the owner's app.log 09:10 UTC): a run skipped for the missing browser used up its time, so it was lost and nobody was told. It stays due, as for a missing network below (20 Dec 2026), and runs when the browser is there (Settings' row offers the download); said once a day (sayOnce).
    if (browserMissing()) { log('apply', 'scheduled run waits', {kind, why: "Jobadabra's browser is not downloaded yet"}); sayOnce('waitSaid', () => tellWaits(kind)); return true; }
    // Why (the owner's app.log, 19 Dec 2026 09:08 UTC, via coordinator 27): with no network 7 of 8 checks failed on the name lookup, the run said "no job is ready" and its time was gone. It stays due, as a scheduled search does (lib/schedule.js).
    if (!(await online())) { log('apply', 'scheduled run waits', {kind, why: 'no network'}); return true; }
    return false;
  }
  // One due run: its time is used before it starts, and given back when the network was lost before anything started.
  async function runOnce(kind, slot, since) {
    save(kind, {since: new Date(clock()).toISOString()});
    const end = await run(kind, slot).catch(error => log('apply', 'scheduled run failed', {kind, error: String(error?.message || error).slice(0, 200)}));
    if (end === 'offline') save(kind, {since});
    else if (kind === 'apply') goesOn(slot, end);
  }
  // No daily limit: the time `slot` has more jobs to send as long as its last run started one. A run that started nothing (none ready, no AI credit, Full automation off) ends it, so it can never go round for nothing.
  const noLimit = () => pro() && saidAll(storage.settings());
  function goesOn(slot, started) {
    const more = noLimit() && started > 0 ? {slot, at: clock()} : null;
    if (more || saved(storage.settings()).more) save('more', more);
  }
  // The next jobs of today's Apply for me, once the last ones are through; -> whether a run was made. Yesterday's rest is not made up: the next chosen time starts afresh.
  async function runMore(more) {
    if (!noLimit() || dayOf(more.slot) !== dayOf(clock())) { save('more', null); return; }
    if (sessions.list().some(item => item.background?.mode === 'auto' && !item.outcome && AT_WORK.has(item.background.state)) || await waits('apply')) return;
    const end = await run('apply', more.slot).catch(error => log('apply', 'scheduled run failed', {kind: 'apply', error: String(error?.message || error).slice(0, 200)}));
    if (end !== 'offline') goesOn(more.slot, end);
  }

  // One look at one schedule: nothing, its due run, or the next jobs of today's Apply for me.
  async function lookAt(kind) {
    const settings = storage.settings(), on = isOn(settings, kind), since = saved(settings)[kind]?.since;
    if (!on) { if (since) save(kind, {}); if (kind === 'apply' && saved(settings).more) save('more', null); return; }   // off: turned on again it waits for its next time
    if (!since) { save(kind, {since: new Date(clock()).toISOString()}); return; }
    const slot = dueSlot(settings, kind, clock()), next = nextApplyAt(settings, kind, clock());
    // Why (13 Dec 2026, owner: "we should popup if this is a problem/blocking"): the window asks for the download just before a run that would be skipped (once a day, renderer/pages/schedule-needs-browser.js).
    if (next !== null && next <= clock() + TICK_MS && browserMissing() && !cloud()?.elsewhere(kind, next)) askBrowser();
    const more = kind === 'apply' && slot === null && saved(settings).more;
    if (slot === null && !more) return;
    if (cloud() ? cloud().elsewhere(kind, slot ?? more.slot) : storage.settings().cloudRuns?.entries?.length) { log('apply', 'scheduled run left alone: our servers have it, or have not answered', {kind}); return; }
    if (more) await runMore(more);
    else if (!(await waits(kind))) await runOnce(kind, slot, since);
  }

  async function check() {
    if (busy) return;
    busy = true;
    try {
      await cloud()?.back();   // asked before anything starts here: a run our servers have is not done twice
      report.together(Object.keys(MODES).every(kind => isOn(storage.settings(), kind) && dueSlot(storage.settings(), kind, clock()) !== null));
      for (const kind of Object.keys(MODES)) await lookAt(kind);
    } finally { busy = false; report.together(false); }
  }

  // The kind whose next run is prepared: Apply for me when it is on and may run, else Ready to send; one at a time, so never more than 3 jobs wait tailored. -> {kind, slot, n} or null.
  async function nextUp() {
    const settings = storage.settings();
    for (const kind of Object.keys(MODES)) {
      if (!isOn(settings, kind) || !saved(settings)[kind]?.since) continue;
      const slot = nextApplyAt(settings, kind, clock()), {n} = await mayRun(kind);
      if (n && slot > clock() && !cloud()?.elsewhere(kind, slot)) return {kind, slot, n};
    }
    return null;
  }
  const anyDue = () => Object.keys(MODES).some(kind => isOn(storage.settings(), kind) && dueSlot(storage.settings(), kind, clock()) !== null);

  // Why (14 Dec 2026, red journey on #4702): preparing ran beside the person's own "Check apply readiness" and the two took turns on one form reader, so the person's check hung. It waits, and goes on at a later look.
  const giveWay = () => anyDue() || !!readiness()?.askedNow?.();

  /** Prepares the next run's jobs (form checked, CV and letter tailored) while nothing else happens; a run that becomes due, or a check the person asks for, stops it before its next step. Starts no application. */
  async function ahead() {
    if (busy || giveWay() || browserMissing() || !canRead()) return;
    const next = await nextUp(), made = next && madeFor(next.kind, next.slot);
    if (!next || made && (made.full || made.checks >= MAX_CHECKS || made.tailors >= MAX_TAILORS || clock() - made.at < AHEAD_MS)) return;
    if (!(await online()) || busy) return;   // `busy` last: a run may have started meanwhile
    busy = true;
    let stopped = false;   // then the next look goes on at once, not an hour later
    try {
      const {ready, checks: spent, tailors, lost, offline} = await prepare(next.kind, next.n, {spent: made, until: () => (stopped ||= giveWay())});
      const checks = offline ? spent - lost : spent;   // with the network up a check with no answer still counts: it cost a read, and the limit is per run time
      save('ahead', {kind: next.kind, slot: next.slot, at: stopped || offline ? 0 : clock(), checks, tailors, full: ready.size >= next.n});
      log('apply', 'next scheduled run prepared', {kind: next.kind, ready: ready.size, checks, tailors});
    } catch (error) { log('apply', 'preparing the next scheduled run failed', {error: String(error?.message || error).slice(0, 200)}); } finally { busy = false; }
  }
  return {check, ahead, look: report.look};
}

/** Looks every 10 minutes, a minute after the app starts and a minute after the computer wakes; never in a twin, which runs nothing on a schedule (lib/twin.js). -> {stop()}. */
export function startScheduledApply(storage, {applyBatch, tailor, powerMonitor, pro}) {
  if (isTwin()) return {stop: () => {}};
  const {check, ahead, look} = createScheduledApply(storage, {applyBatch, tailor, pro});
  const tick = async () => { await check(); await ahead(); await check(); };   // again: a time that came while jobs were prepared
  const timer = setInterval(tick, TICK_MS), reports = setInterval(look, LOOK_MS), first = setTimeout(tick, 60 * 1000);
  powerMonitor?.on('resume', () => setTimeout(tick, 60 * 1000));
  const stopHearing = onBrowserReady(tick);   // a run that waited for the browser starts now
  return {stop: () => { stopHearing(); clearInterval(timer); clearInterval(reports); clearTimeout(first); }};
}
