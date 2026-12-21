// The Jobs list the window already shows, for choosing an Apply batch's jobs without reading the whole list again.
// Why (21 Dec 2026, A57, the owner's 5-job batch): that read took 34 s before anything started (median 37 s of 65 reads). The list only chooses: each job is still read fresh in the store when it is
// queued (its stage, a run that is held or was pressed, its Background limit; background-apply-store.js queue), and a run in this app is seen at once (lib/apply.js `fresh`).
// Guard: test/guards/safety/batch-from-shown-list.test.js.
import {log} from './log.js';
import * as viewCache from './view-cache.js';

export const SHOWN_MAX_MS = 10 * 60_000;   // coordinator 27, 21 Dec 2026: at most 10 minutes since the store was asked
const outdated = new Map();   // Notion workspace -> when this app last changed what only a full read shows (a job's kit and its eligibility)
const workspace = storage => storage.settings?.()?.notionIds?.NOTION_APPLICATIONS_DB || '';

/** A kit was drafted, or drafted again, here: the shown list may still hold the old one, so the next batch reads the list from the store. */
export const kitChanged = (storage, now = Date.now()) => { outdated.set(workspace(storage), now); };

/**
 * What a batch of `n` chooses from: the jobs on screen (only the ticked `jobCodes` when given) when `pick(jobs)` finds every job asked for among them, else null (the caller reads the list).
 * The app's own dismissals, applications and deletions are already written into this copy (view-cache.js statusChanged, jobDeleted). null too for a list with no known read time, older than
 * SHOWN_MAX_MS, or read before the last kit this app drafted, and on this computer's own store.
 */
export function shownJobs(storage, {jobCodes = null, n, pick}, now = Date.now()) {
  if (storage.settings?.()?.store === 'sqlite') return null;   // this computer's own store is a local read, no network: always fresh
  const {jobs, readAt} = viewCache.recall(storage, 'jobs')?.result || {}, at = Date.parse(readAt || '');
  if (!Array.isArray(jobs) || !(at <= now) || now - at > SHOWN_MAX_MS || at <= (outdated.get(workspace(storage)) ?? -Infinity)) return null;
  const codes = jobCodes?.length ? new Set(jobCodes.map(String)) : null, mine = codes ? jobs.filter(job => codes.has(String(job.code))) : jobs;
  if (pick(mine).length < Math.min(n, codes?.size || n)) return null;
  log('apply', 'the batch chose from the list on screen', {ageSeconds: Math.round((now - at) / 1000)});
  return mine;
}
