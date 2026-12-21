// The applications cancelled before the app kept that mark (scheduledApply.cancelled, lib/scheduled-apply.js): found once after the update from each job's own stored run, so they leave Applying too.
// Why (A66, seen live 21 Dec 2026): a cancelled job came back under Needs you as a job only checked. `taken` also holds the jobs a schedule or our servers started, so it is never read as a cancel:
// only a run whose stored reason is the person's Cancel is. A job filled in Chrome has no stored run, so it is left as it is, and so is one applied to again since (`startedSince`, or an open session). No site and no AI. Guard: test/unit/main/old-cancels.test.js.
import {createBackgroundApplyStore} from './background-apply-store.js';
import {log as appLog} from './log.js';
import * as terminals from './terminals.js';
import {isTwin} from './twin.js';

const AFTER_MS = 90 * 1000;   // after the start's first minute, which reopens the saved forms

/** -> how many jobs were marked. Runs once per install; a store that could not be read is asked again at the next start. */
export async function markOldCancels(storage, {read = url => createBackgroundApplyStore(storage).read(url), byUrl = terminals.byUrl, log = appLog} = {}) {
  const now = () => storage.settings().scheduledApply || {}, {taken = [], cancelled = [], startedSince = [], cancelsRead = false} = now();
  if (cancelsRead) return 0;
  const found = [];
  let failed = 0;
  for (const url of taken.filter(each => !cancelled.includes(each) && !startedSince.includes(each) && !byUrl(each))) {   // one at a time: each read starts the engine
    try { if ((await read(url))?.reason === 'cancelled') found.push(url); } catch (error) { if (error?.code !== 'no_application') failed += 1; }   // words-ok: our own hand-off reason id
  }
  const {startedSince: again = [], ...mine} = now(), marked = found.filter(url => !again.includes(url));   // read again: a cancel, or an application, may have come meanwhile
  storage.saveSettings({scheduledApply: {...mine, cancelled: [...new Set([...marked, ...(mine.cancelled || [])])], cancelsRead: !failed, ...(failed ? {startedSince: again} : {})}});
  log('apply', 'cancels from before the update marked', {read: taken.length, marked: marked.length, failed});
  return marked.length;
}

/** Starts the pass once the start is over (never in the demo or the twin); the window reads its job list again when something was marked. */
export function startOldCancels(storage, {demo, toWindow}) {
  if (demo || isTwin()) return;
  setTimeout(async () => {
    try { if (await markOldCancels(storage)) toWindow('moved', ['cancelled']); } catch (error) { appLog('apply', 'old cancels were not read', {error: String(error?.message || error).slice(0, 200)}); }
  }, AFTER_MS).unref?.();
}
