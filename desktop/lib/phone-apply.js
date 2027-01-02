// The iPhone's "Apply": whether a filling may start for that job now, and the start itself, in Background automation only, so the person presses Send. Nothing here sends.
// Owner, 1 Jan 2027: "To be able to trigger an apply on the server" (the approved words: "Jobadabra on your computer fills this form. You send it.").
// Invariants: Full automation never reaches a press from the phone, whatever Settings say; the store and the sessions are read at the moment of starting, never taken from the press;
//   an asking counts for 3 days; the job gets the same readiness step as the app's own Apply (its kit, its eligibility) before it is filled; a start is noted here before it is made, so one whose outcome is unknown is not tried again;
//   one computer takes a press at our site before it starts (two may share an install number), and after a crash that same computer looks again. Guard: test/guards/safety/phone-apply.test.js.
import {log as appLog} from './log.js';
import * as terminals from './terminals.js';
import * as engine from './store/engine.js';
import {isTwin} from './twin.js';
import {underWay} from './under-way.js';
import {createBackgroundApplyStore} from './background-apply-store.js';
import * as readySite from './ready-site.js';
import {kitIn, notEligible} from './apply-readiness.js';
import {kitThroughStep} from '../renderer/apply-readiness-read.js';
import {sendOwnerFor} from './send-owner.js';
import {jobCode} from './job-code.js';
import {findBackgroundBrowser} from './background-browser-download.js';

/** Why a filling did not start, as the phone is told (jobadabra-phone lib/copy.mjs REFUSED; one it does not know reads as 'other'). */
export const REFUSALS = ['sent', 'closed', 'dismissed', 'eligible', 'setup', 'old', 'other'];
export const APPLY_MS = 3 * 86400_000;
const NOT_SENT = new Set(['', 'Saved', 'Kit ready', 'Recruiter lead', 'Applying', 'Dismissed', 'Closed']);   // an Applications stage that says nothing left this person (Applying: under way, below)
const GONE = new Set(['Closed', 'Not seen']);

// Why (3 Jan 2027, seen on 0.9.131): any run ever kept for a job counted as under way, so a press for a job cancelled weeks before was refused. These ends sent nothing.
// A run stopped at a robot check is not here: a new start is refused for it (background-apply-store.js queue), so the computer is still where to look.
const SENT_NOTHING = new Set(['cancelled', 'no_progress', 'not_sent']);   // words-ok: our own hand-off reason ids
/** -> over(url, text) for underWay: one of those ends, and the queue's own rule says a new start begins afresh (no Submit reserved). */
const overFor = (storage, call) => async (url, text) => {
  let state;
  try { state = JSON.parse(text); } catch { return false; }
  return SENT_NOTHING.has(state?.reason) && createBackgroundApplyStore(storage, {call}).ended(url);
};

let filler = null;   // set once the Apply handlers are up: how to start, and whether this app can fill at all
/** Takes what phoneFiller() made, once the Apply handlers are up; until then no press starts anything. */
export const setPhoneFiller = given => { filler = given; };
// When the person cancelled or stopped a batch holding a job (by its code): an Apply pressed on the phone before that is over (the newest decision wins); one pressed after runs.
const offAt = new Map();
let offAll = 0;   // Sessions' Cancel all: every press made before it
/** The person stopped or cancelled on this computer: by job `codes`, job `urls`, or `all` (Cancel all). A press made before it is over, also after a restart: noted in
 * this computer's settings for as long as a press counts. */
export function calledOff({codes = [], urls = [], all = false} = {}, now = Date.now()) {
  const named = [...codes, ...urls.map(jobCode)];
  if (all) offAll = now;
  for (const code of named) offAt.set(code, now);
  const storage = filler?.storage;
  if (!storage) return;
  try {
    const kept = storage.settings().phoneCalledOff ?? {};
    const jobs = Object.entries(kept.jobs ?? {}).filter(([, when]) => now - when <= APPLY_MS);
    storage.saveSettings({phoneCalledOff: {all: all ? now : kept.all ?? 0, jobs: Object.fromEntries([...jobs, ...named.map(code => [code, now])])}});
  } catch (error) { appLog('phone', 'stop not noted', {error: error.name}); }   // the person's Stop goes through whatever the note does
}
/** -> the job's press made at `at` was called off, in this run of the app or one before. */
const wasCalledOff = (storage, code, at) => {
  const kept = storage.settings?.().phoneCalledOff ?? {};
  return [offAll, offAt.get(code), kept.all, kept.jobs?.[code]].some(when => when >= at);
};
/** -> the app can take a phone's Apply now. The copy says so to the phone (`apply: 1`). */
export const phoneCanApply = () => !!filler?.ready();

const browserThere = storage => !!findBackgroundBrowser(storage.path('background-browser-runtime'));

/** What the app's own Apply for one job does, pinned to Background automation: {ready(), can(job), prepare(job), fill(url, details)}. `prepare(job)`: Apply readiness (lib/apply-readiness.js). `held(url)`: a batch of the person's is being prepared, or waits for their yes with this job. */
export function phoneFiller({DEMO, allowanceBlock, aiNeeded, applyRunner, background, needsNotion, prepare, storage, clock = Date.now, twin = isTwin, browser = browserThere, held = () => false}) {
  const blocked = () => needsNotion('apply') || aiNeeded();
  // This press's own choice, never Settings': no Full automation confirmation exists for it, so the Submit gate has nothing to act on.
  const pinned = () => ({chosenAt: new Date(clock()).toISOString(), autoConfirmedAt: '', linkedinConfirmedAt: ''});
  return {
    storage,
    ready: () => !DEMO && !twin() && !blocked() && browser(storage),
    /** -> 'yes' | 'later' (no free form slot now) | 'setup'; nothing is written. */
    can: async job => {
      if (blocked() || await allowanceBlock()) return 'setup';
      if (held(job.url)) return 'later';   // nothing beside a batch: once it is answered, its own row is there, or the press is looked at again
      const room = await background.canQueue('fill', pinned(), [job]);
      if (room.ok) return 'yes';
      return room.code === 'no-room' ? 'later' : room.code === 'BACKGROUND_BROWSER_MISSING' ? 'setup' : 'other';
    },
    prepare,
    fill: (url, details) => applyRunner.applyOne(storage, url, details, {hidden: {applyMode: 'fill', enqueue: (jobs, which) => background.enqueue(jobs, which, pinned(), {allowIneligible: false})}}),
  };
}

const urlsOf = job => (job.copies?.length ? job.copies : [job.url]);

/** Whether this computer may go on with the press -> '' | 'later' | 'elsewhere' | 'sent' | what the filler said. The claim comes first: only the computer that has the press
 * spends AI on it or touches the job's hold at our site (so a hold is let go only from there on); our site is asked next, as every start and before any AI is spent (this
 * computer may have been off while our server sent the job). */
async function taken(filling, asked, claim, urls, owner, giveBack) {
  const can = await filling.can(asked);
  if (can !== 'yes') return can;
  const mine = await claim();
  if (mine !== true) return mine === false ? 'elsewhere' : 'later';
  try {
    for (const url of urls) {
      const held = await owner.claimStart(url);
      if (held) { await giveBack(); return held === 'sent' ? 'sent' : 'later'; }
    }
  } catch { await giveBack(); return 'later'; }
  return '';
}

/** The app's own Apply readies the job first, as the Jobs row does (renderer/pages/jobs-apply-row.js): its kit when missing, and with it whether the person may apply. -> '' or why not. */
async function readied(filling, job) {
  try {
    const kit = await kitThroughStep({applyReadiness: filling.prepare}, job);
    if (kit?.ok && !kit.ineligible) return '';
    appLog('phone', 'apply not readied', {refused: kit?.refused === true, ineligible: !!kit?.ineligible});
    if (kit?.ineligible) return 'eligible';
    return kit?.refused || kit?.needsNotion || kit?.needsMove || kit?.needsAi ? 'setup' : 'other';
  } catch (error) {
    appLog('phone', 'apply not readied', {error: error.name});
    return 'other';
  }
}

/** The start itself -> 'done', or why nothing was started (the hold is let go). A start that threw is not tried again: how far it got is unknown. */
async function startedFill(filling, job, giveBack) {
  try {
    const result = await filling.fill(job.url, {title: job.title || '', company: job.company || '', location: job.location || '', workMode: job.work_mode || ''});
    if (result?.ok || result?.outcomes?.some(each => each.status === 'busy' || each.status === 'already-queued')) return 'done';   // a session of it appeared meanwhile: nothing was started there, its own row says the rest
    await giveBack();
    appLog('phone', 'apply not started', {code: result?.code || ''});
    return result?.code === 'BACKGROUND_BROWSER_MISSING' ? 'setup' : 'other';
  } catch (error) {
    appLog('phone', 'apply failed', {error: error.name});
    return 'other';
  }
}

/** The presses started here, by job code and the press's time, kept 3 days in this computer's settings. */
const startsKept = (storage, now) => ({
  has: (code, at) => storage.settings().phoneStarts?.[code] === at,
  add: (code, at) => storage.saveSettings({phoneStarts: {...Object.fromEntries(Object.entries(storage.settings().phoneStarts ?? {}).filter(([, when]) => now() - when <= APPLY_MS)), [code]: at}}),
});

/**
 * -> apply(job, at, claim): 'done' | 'later' (nothing was started: asked again at the next look) | 'elsewhere' (another computer took it) | one of REFUSALS.
 * `job`: the row of Jobs with the press's code, or undefined. `claim()` -> true (this computer's), false (another's), anything else (can't tell: nothing starts).
 */
export function phoneApplyFor(storage, {call = engine.call, sessions = terminals, night = readySite.status, started = job => underWay(storage, job, {sessions, call, night, over: overFor(storage, call)}), with: given = () => filler, now = Date.now, owner = sendOwnerFor(storage), marks = startsKept(storage, now)} = {}) {
  /** What is known about every copy of the posting -> {stages, statuses, under}. */
  const known = async job => {
    const urls = job.copies?.length ? job.copies : [job.url];
    const rows = await Promise.all(urls.map(async url => ({app: await call(storage, 'applications', 'get', {url}), match: await call(storage, 'matches', 'get', {url}),
      under: await started({...job, url})})));
    return {stages: rows.map(row => row.app?.stage || ''), statuses: rows.map(row => row.match?.status || ''), under: rows.some(row => row.under), kit: rows.some(row => kitIn(row.app)), ineligible: !!job.ineligible || rows.some(row => notEligible(row.app))};
  };
  const open = job => (job.copies?.length ? job.copies : [job.url]).some(url => sessions.byUrl(url));
  /** What stands in the way now -> {why} | {found}. */
  const standing = async (job, at) => {
    let found;
    try { found = await known(job); } catch { return {why: 'later'}; }   // not knowing starts nothing
    const {stages, statuses, under, ineligible} = found;
    if (stages.some(stage => !NOT_SENT.has(stage))) return {why: 'sent'};
    if (stages.includes('Closed') || GONE.has(statuses[0])) return {why: 'closed'};
    if (stages.includes('Dismissed') || statuses.includes('Dismissed') || job.status === 'dismissed') return {why: 'dismissed'};
    if (under || stages.includes('Applying')) return {why: 'other'};   // started before, here or on another computer, and nothing Applying here shows: the computer is where to look
    if (wasCalledOff(storage, job.code, at)) return {why: 'other'};   // called off on the computer after it was pressed
    if (ineligible) return {why: 'eligible'};   // not eligible: nothing is filled from the phone; the computer shows why, and there they may still apply
    return {found};
  };
  return async (job, at, claim = async () => true) => {
    if (job && open(job)) return 'done';   // already in Applying, however old the asking: once per job
    // This press was started here before (the app died, or its answer was lost): never again. A run kept for it means it did start, though its row is not back yet.
    if (job && marks.has(job.code, at)) { try { return (await known(job)).under ? 'done' : 'other'; } catch { return 'later'; } }
    if (!(now() - at <= APPLY_MS)) return 'old';
    if (!job) return 'closed';
    const first = await standing(job, at);
    if (first.why) return first.why;
    const filling = given();
    if (!filling?.ready()) return 'setup';
    const urls = urlsOf(job), giveBack = () => Promise.all(urls.map(url => owner.give(url))).catch(() => {});
    const asked = {url: job.url, title: job.title || '', company: job.company || ''};
    let not;
    try { not = await taken(filling, asked, claim, urls, owner, giveBack); } catch { not = 'later'; }
    if (not) return not;
    not = await readied(filling, {...job, kit: job.kit === true || first.found.kit});   // it takes a while, so all is looked at again after it
    if (not) { await giveBack(); return not; }
    try {
      if (open(job)) return 'done';   // pressed on the computer meanwhile, which holds it at our site itself
      not = (await standing(job, at)).why || await filling.can(asked).then(can => (can === 'yes' ? '' : can));
      if (not) { await giveBack(); return not; }
      marks.add(job.code, at);
    } catch { await giveBack(); return 'later'; }
    return startedFill(filling, job, giveBack);
  };
}
