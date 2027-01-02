// When the account's copy on our servers is brought up to date: soon after a change (an application's new step at once), a minute after the app starts, after sleep, right after the yes, and every quarter of an hour; only what changed is sent (off).
// Invariants: without the switch nothing is started, read or asked; without the yes nothing is read or asked; the demo never runs it; one run at a time; a computer the site does not trust yet waits for hours, not minutes;
// none starts while the data is being moved (Why (2 Jan 2027): our site refuses it then, and each try first read Notion beside the move and counted as a failed reply in our health alert).
// Today it sends the jobs, applications and the phone's lists (lib/store-push.js). Guard: test/unit/main/store-run.test.js.
import crypto from 'node:crypto';
import {running as moveRunning} from './home-move.js';
import {log as appLog} from './log.js';
import {changes} from './person-changes.js';
import {shownApplying, shownSteps} from './phone-lists.js';
import {byKey} from './store-age.js';
import * as storeConsent from './store-consent.js';
import {pushStore} from './store-push.js';
import {readLinks, readTables} from './store-push-read.js';

export const SLOW_MS = 3000, FIRST_MS = 60_000, AWAKE_MS = 30_000, EVERY_MS = 15 * 60_000, SOON_MS = 45_000, STEP_MS = 2000, UNTRUSTED_MS = 6 * 60 * 60_000;

/** A Focus step's id on the server: from what it is about, so it stays while the step stays and its words change. */
export const stepId = item => crypto.createHash('sha256').update([item.kind, item.page_id || item.job_url || item.title].join('|')).digest('hex').slice(0, 16);

// Where each application stands, whatever the order of the rows: what the phone must not be late with.
const stepsOf = rows => JSON.stringify((rows || []).map(row => [row.id, row.stage, row.section].join('|')).sort());

/** The phone's lists as the copy takes them: the locked copy's own rows, each Focus step with its id, each Applying row with its job's link. `copy`: lib/phone-lists.js phoneLists' answer; `focus`, `applying`: the reads it was cut from. */
export function storeLists(copy, focus = [], applying = []) {
  const steps = shownSteps(focus), rows = shownApplying(applying, Date.parse(copy.made));
  const seen = new Map();
  return {focus: copy.focus.map((row, i) => {
    const id = stepId(steps[i]), before = seen.get(id) || 0;   // two steps about the same thing are two rows, never one
    seen.set(id, before + 1);
    return {...row, id: before ? `${id}-${before + 1}` : id};
  }), applying: copy.applying.map((row, i) => ({...row, url: rows[i]?.url || ''}))};
}

// What the log says of a round that ended well but did not copy everything.
const remarks = ({differs, invalid, held}) => [
  differs && ['the copy kept its own value for some rows', {rows: differs}],
  invalid && ['the copy cannot take some rows as they are: they go again when they change', {rows: invalid}],
  held && ['deletes held back: most of a table is gone here', {reason: held}],
].filter(Boolean);

// The person's own changes under their jobs' link keys, for the push; nothing when none are noted, or their keys cannot be read: they then go without an age.
async function noted(storage, readLinks) {
  const mine = changes(storage), urls = Object.keys(mine);
  const keys = urls.length ? await readLinks(storage, urls).catch(() => null) : null;
  return keys ? {changed: byKey(mine, keys)} : {};
}

/**
 * -> {run(), changed(name, value), start({powerMonitor}), state() -> {stopped: 'not trusted' | 'taken' | 'restarted' | 'many gone' | null, progress?: {step: 'reading'} | {step: 'sending', sent, total}, failed?: true, copiedAt: ISO time of the last round that ended well | null}} (kept across restarts; nothing without a yes).
 * `lists`: async () -> {copy, focus, applying} or null while they are not known; `parts`: for tests. */
export function createStoreRun(storage, {lists, demo = false, env = process.env, now = Date.now, told = () => {}, moved = () => {}, ended = () => {}, log = (message, extra) => appLog('store', message, extra), parts = {}} = {}) {
  const use = {agreed: storeConsent.agreed, copyKept: storeConsent.copyKept, readLinks, readTables, pushStore, moving: moveRunning, ...parts};
  let running = null, waitUntil = 0, waitedOn = '', progress = null, failed = false;
  // How far the round under way is, for the card: the first one from its start, a later one only once it has taken SLOW_MS.
  function follow() {
    let step = {step: 'reading'}, shown = !kept().copiedAt;
    const show = () => { if (shown) { progress = step; moved(); } };
    const slow = shown ? null : setTimeout(() => { shown = true; show(); }, SLOW_MS);
    slow?.unref?.();
    show();
    return {sending: sent => { step = {step: 'sending', ...sent}; show(); }, end: () => { clearTimeout(slow); if (progress) { progress = null; moved(); } }};
  }
  const yes = () => storage.settings().storeConsent?.yes?.at || '';   // a new yes ends the wait: the person did what a refusal asks for
  const kept = () => ({stopped: storage.settings().storeStopped || null, copiedAt: storage.settings().storeCopiedAt || null});
  const say = patch => { const was = kept(); if (Object.entries(patch).some(([key, value]) => was[key] !== value)) { storage.saveSettings({...('stopped' in patch ? {storeStopped: patch.stopped} : {}), ...('copiedAt' in patch ? {storeCopiedAt: patch.copiedAt} : {})}); told(); } };
  const off = () => demo || !storeConsent.storeOn(env);

  async function once() {
    if (off() || (now() < waitUntil && yes() === waitedOn)) return null;
    if (use.moving()) { later(); return null; }   // asked again shortly: what asked for this round would else wait for the quarter-hour
    if (!use.agreed(storage)) { failed = false; say({stopped: null, ...(use.copyKept(storage) ? {} : {copiedAt: null})}); return null; }   // a yes to older words: nothing is sent, and the copy is still as old as it was
    const going = follow();
    try { return await round(going); } finally { going.end(); ended(); }   // `ended`: after every round, however it went
  }

  async function round(going) {
    const tables = await use.readTables(storage).catch(() => undefined);   // not read: the jobs are left as they are
    const shown = tables && await lists?.().catch(() => null);   // without the jobs no row could name its job: the lists wait
    let cut = shown ? storeLists(shown.copy, shown.focus, shown.applying) : null;
    // A row's link may be spelled another way than its job's: without the keys the lists wait, or such rows would look gone and be taken off the phone.
    const links = cut && await use.readLinks(storage, cut.applying.map(row => row.url).filter(Boolean)).catch(() => null);
    const ages = tables ? await noted(storage, use.readLinks) : {};
    const pushed = await use.pushStore(storage, {onProgress: going.sending, tables, ...ages, ...(links ? {lists: {...cut, links}, made: shown.copy.made, language: shown.copy.language} : {})});
    failed = !pushed.ok && !['not trusted', 'taken', 'restarted', 'full', 'no consent'].includes(pushed.reason);   // four have their own words; without a yes nothing is tried again
    if (pushed.ok) {
      // Also when there was nothing to send; never when the jobs could not be read: nothing current was copied then.
      say({stopped: pushed.held || null, ...(tables ? {copiedAt: new Date(now()).toISOString()} : {})});
      for (const [line, more] of remarks(pushed)) log(line, more);
    }
    else {
      if (['not trusted', 'taken', 'restarted'].includes(pushed.reason)) { waitUntil = now() + UNTRUSTED_MS; waitedOn = yes(); say({stopped: pushed.reason}); }
      if (pushed.reason === 'full') say({stopped: 'full'});   // said until a round ends well: deletes here make room
      log('the copy was not brought up to date', {reason: pushed.reason});
    }
    return pushed;
  }

  const seen = new Map();
  let soon = null, quick = false, steps = null;
  // A send already due soon is never put off by a change that can wait: it takes that change along.
  const later = (wait = SOON_MS) => {
    if (quick && wait === SOON_MS) return;
    clearTimeout(soon);
    quick = wait < SOON_MS;
    soon = setTimeout(() => { quick = false; send(); }, wait);
    soon.unref?.();
  };
  /** What a screen shows changed (`value`: the new one): one push after a quiet SOON_MS, so a burst is one. The same value again asks for nothing; the quarter-hour stays the safety net. */
  function changed(name, value) {
    if (off() || !use.agreed(storage)) return;
    const mark = crypto.createHash('sha256').update(JSON.stringify(value ?? null)).digest('base64');
    if (seen.get(name) === mark) return;
    seen.set(name, mark);
    // Why (2 Jan 2027, seen live): a fill had ended and the iPhone still said "Filling the form" a minute later, held by the 45 quiet seconds. A new step goes at once.
    const now = name === 'applying' ? stepsOf(value) : steps, moved = steps !== null && now !== steps;
    steps = now;
    later(moved ? STEP_MS : SOON_MS);
  }
  // A change while a run is under way may have missed it: once that run ends, another goes (never two at once). A long wait after a refusal holds here too (once()).
  const send = () => (running ? running.then(send) : run());

  // A call made while one runs gets that run's answer: the next timer sends what it missed.
  const run = () => {
    running ||= once().catch(error => { log('the copy could not be brought up to date', {error: String(error?.message || error).slice(0, 120)}); return null; }).finally(() => { running = null; });
    return running;
  };

  function start({powerMonitor} = {}) {
    if (off()) return;
    setTimeout(run, FIRST_MS).unref?.();
    setInterval(run, EVERY_MS).unref?.();
    powerMonitor?.on('resume', () => setTimeout(run, AWAKE_MS).unref?.());
  }
  const state = () => (off() || !(use.agreed(storage) || use.copyKept(storage)) ? {stopped: null, copiedAt: null} : {...kept(), ...(progress ? {progress} : {}), ...(failed ? {failed} : {})});
  return {run, changed, start, state};
}
