// When the account's copy on our servers is brought up to date: a minute after the app starts, after sleep, right after the yes, and every quarter of an hour; only what changed is sent (off).
// Invariants: without the switch nothing is started, read or asked; without the yes nothing is read or asked; the demo never runs it; one run at a time; a computer the site does not trust yet waits for hours, not minutes.
// Today it sends the jobs, applications and the phone's lists (lib/store-push.js). Guard: test/unit/main/store-run.test.js.
import crypto from 'node:crypto';
import {log as appLog} from './log.js';
import {shownApplying, shownSteps} from './phone-lists.js';
import * as storeConsent from './store-consent.js';
import {pushStore} from './store-push.js';
import {readTables} from './store-push-read.js';

export const FIRST_MS = 60_000, AWAKE_MS = 30_000, EVERY_MS = 15 * 60_000, UNTRUSTED_MS = 6 * 60 * 60_000;

/** A Focus step's id on the server: from what it is about, so it stays while the step stays and its words change. */
export const stepId = item => crypto.createHash('sha256').update([item.kind, item.page_id || item.job_url || item.title].join('|')).digest('hex').slice(0, 16);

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

/**
 * -> {run(), start({powerMonitor}), state() -> {stopped: 'not trusted' | 'taken' | 'many gone' | null, copiedAt: ISO time of the last round that ended well | null}} (kept across restarts; nothing without a yes).
 * `lists`: async () -> {copy, focus, applying} or null while they are not known; `parts`: for tests. */
export function createStoreRun(storage, {lists, demo = false, env = process.env, now = Date.now, log = (message, extra) => appLog('store', message, extra), parts = {}} = {}) {
  const use = {agreed: storeConsent.agreed, copyKept: storeConsent.copyKept, readTables, pushStore, ...parts};
  let running = null, waitUntil = 0;
  const kept = () => ({stopped: storage.settings().storeStopped || null, copiedAt: storage.settings().storeCopiedAt || null});
  const say = patch => { const was = kept(); if (Object.entries(patch).some(([key, value]) => was[key] !== value)) storage.saveSettings({...('stopped' in patch ? {storeStopped: patch.stopped} : {}), ...('copiedAt' in patch ? {storeCopiedAt: patch.copiedAt} : {})}); };
  const off = () => demo || !storeConsent.storeOn(env);

  async function once() {
    if (off() || now() < waitUntil) return null;
    if (!use.agreed(storage)) { say({stopped: null, ...(use.copyKept(storage) ? {} : {copiedAt: null})}); return null; }   // a yes to older words: nothing is sent, and the copy is still as old as it was
    const tables = await use.readTables(storage).catch(() => undefined);   // not read: the jobs are left as they are
    const shown = tables && await lists?.().catch(() => null);   // without the jobs no row could name its job: the lists wait
    const pushed = await use.pushStore(storage, {tables, ...(shown ? {lists: storeLists(shown.copy, shown.focus, shown.applying), made: shown.copy.made, language: shown.copy.language} : {})});
    if (pushed.ok) {
      // Also when there was nothing to send; never when the jobs could not be read: nothing current was copied then.
      say({stopped: pushed.held || null, ...(tables ? {copiedAt: new Date(now()).toISOString()} : {})});
      if (pushed.held) log('deletes held back: most of a table is gone here', {reason: pushed.held});
    }
    else {
      if (['not trusted', 'taken'].includes(pushed.reason)) { waitUntil = now() + UNTRUSTED_MS; say({stopped: pushed.reason}); }
      log('the copy was not brought up to date', {reason: pushed.reason});
    }
    return pushed;
  }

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
  const state = () => (off() || !(use.agreed(storage) || use.copyKept(storage)) ? {stopped: null, copiedAt: null} : kept());
  return {run, start, state};
}
