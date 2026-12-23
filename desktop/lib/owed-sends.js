// The Sends a site confirmed that the store has not taken yet: kept in the settings, so a restart does not lose them, and written again until one is saved.
// Why (23 Dec 2026, owner live on 0.9.106: "Submission confirmed. Could not update Sent."): the write was asked three times in 10 s and then never again, so a sent job still counted as not applied and could be sent twice.
// Invariants: only a Send the site confirmed is kept here (server-env.js markApplied); until it is saved the job reads as Applied in the one job list (markOwed) and to every start of an application (asSent). Nothing here presses anything.
// Guard: test/unit/main/owed-sends.test.js.
import {log as appLog} from './log.js';
import {canStart} from '../renderer/open-to-apply.js';

/** After this long an unsaved Send is let go (its job was deleted, the store was changed). */
export const OWED_KEPT_MS = 30 * 24 * 3600000;
const FIRST_WAIT_MS = 30000, LONGEST_WAIT_MS = 3600000;

const listOf = storage => { const settings = storage.settings?.() || {}; return settings.owedSends || []; };
/** -> the Sends still to be saved: [{url, title, company, why, at, tries, next}]. */
export const owedSends = (storage, now = Date.now()) => listOf(storage).filter(each => now - each.at < OWED_KEPT_MS);
const keep = (storage, list) => {
  try { storage.saveSettings({owedSends: list}); } catch (error) { appLog('extension', `the list of unsaved Sends was not written: ${error.message}`); }   // the mark itself goes on
};

const writing = new WeakMap();   // storage -> the addresses whose write is under way: in memory only, so after a crash the timer asks at once
const underWay = storage => { if (!writing.has(storage)) writing.set(storage, new Set()); return writing.get(storage); };

/** Notes, before the first write, that the Send of `job` is confirmed. -> its entry, the earlier one when it is already owed. */
export function oweSend(storage, {url, title = '', company = ''}, why = '', now = Date.now()) {
  underWay(storage).add(url);   // until settledSend or owedLater: the timer never writes it a second time beside this one
  const list = owedSends(storage, now), known = list.find(each => each.url === url);
  if (known) return known;
  const entry = {url, title, company, why, at: now, tries: 0, next: 0};
  keep(storage, [...list, entry]);
  return entry;
}
/** The job of `url` is Applied in the store, or the person took the Send back or deleted the job: nothing is owed for it. */
export function settledSend(storage, url) {
  underWay(storage).delete(url);
  const list = listOf(storage);
  if (list.some(each => each.url === url)) keep(storage, list.filter(each => each.url !== url));
}
/** The store did not take it: asked again later, each time after a longer wait (30 s up to an hour). */
export function owedLater(storage, url, now = Date.now()) {
  underWay(storage).delete(url);
  keep(storage, owedSends(storage, now).map(each => (each.url === url ? {...each, tries: each.tries + 1, next: now + Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** each.tries)} : each)));
}

/** `app` (a stored application, or null) as it counts: Applied while its confirmed Send is owed, unless the store already holds a later stage. */
export const asSent = (storage, app) => (app && canStart(app.stage) && owedSends(storage).some(each => each.url === app.url) ? {...app, stage: 'Applied'} : app);
/** The same for the job list's rows, in place. -> `result`. */
export function markOwed(storage, result) {
  const urls = new Set(owedSends(storage).map(each => each.url));
  for (const job of urls.size ? result?.jobs || [] : []) if (urls.has(job.url) && canStart(job.stage)) Object.assign(job, {status: 'applied', stage: 'Applied'});
  return result;
}

const running = new WeakSet();
/** The app's own timer, and so its start too: each owed Send whose wait is over is written once more. `mark(url, why, {job})`: server-env.js markApplied, which settles it. */
export async function settleOwed(storage, mark, now = Date.now()) {
  if (running.has(storage)) return;   // one round at a time: a slow store is not asked twice at once
  running.add(storage);
  try {
    for (const each of owedSends(storage, now).filter(one => one.next <= now && !underWay(storage).has(one.url))) {
      const result = await mark(each.url, each.why, {job: {url: each.url, title: each.title, company: each.company}}).catch(error => ({ok: false, error: error.message}));
      appLog('extension', result?.ok ? 'a confirmed Send was saved later' : 'a confirmed Send is still not saved', {tries: each.tries + 1, minutes: Math.round((now - each.at) / 60000)});
    }
  } finally { running.delete(storage); }
}
