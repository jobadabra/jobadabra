// The forms a schedule could not read (lib/scheduled-apply.js): when each is tried again, and which jobs the run's report names once it stops trying (lib/scheduled-report.js).
// Why (owner, 20 Dec 2026, asked via AskUserQuestion: "Only after giving up (Recommended)"): one failed read put a job aside for good and nobody was told. It is tried again after 1 day, then after 3 more, behind the other jobs.
// Invariants: a posting that is gone is never tried again nor named; a job is named once, after its 3rd failure in a row; nothing here opens a form. Guard: test/unit/main/scheduled-unread.test.js.
const WAIT_DAYS = [1, 3], TRIES = WAIT_DAYS.length + 1, KEEP = 500;

// The person's own calendar day: counted in hours, the run of the next morning would come a few minutes too early.
const dayOf = ms => { const day = new Date(ms); return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86400000; };
// A plain link is one an earlier version put aside: it gets one more try.
const entryOf = each => (typeof each === 'string' ? {url: each, at: 0, times: TRIES - 1} : each);
const entriesOf = settings => (settings.scheduledApply?.unread || []).map(entryOf);
const write = (storage, unread) => storage.saveSettings({scheduledApply: {...storage.settings().scheduledApply, unread: unread.slice(-KEEP)}});
const over = entry => !!entry.gone || entry.times >= TRIES;

/** The links put aside now (`held`) and the ones whose next try is due (`again`). Pure. */
export function splitUnread(settings, now = Date.now()) {
  const due = entry => !over(entry) && dayOf(now) - dayOf(entry.at) >= WAIT_DAYS[entry.times - 1], entries = entriesOf(settings);
  return {held: entries.filter(entry => !due(entry)).map(entry => entry.url), again: entries.filter(due).map(entry => entry.url)};
}

/** What a run's checks found: `unread` could not be read (one more failure each), `gone` are closed postings, `read` could be read, so their earlier failures no longer count. */
export function noteReads(storage, {unread = [], gone = [], read = []}, now = Date.now()) {
  const before = entriesOf(storage.settings()), seen = new Set([...unread, ...gone, ...read]);
  if (!unread.length && !gone.length && !before.some(entry => seen.has(entry.url))) return;
  const times = url => (before.find(entry => entry.url === url)?.times || 0) + 1;
  write(storage, [...before.filter(entry => !seen.has(entry.url)), ...unread.map(url => ({url, at: now, times: times(url)})), ...gone.map(url => ({url, at: now, times: TRIES, gone: true}))]);
}

/** The links given up after `since` (ms), for the daily message (lib/daily-wire.js): each of its channels names them by its own last message, so the report's `said` is not read or written. Pure. */
export const givenUpSince = (settings, since) => entriesOf(settings).filter(entry => over(entry) && !entry.gone && entry.at > since).map(entry => entry.url);

/** The links no longer tried and not named yet; from here they count as named. */
export function takeGivenUp(storage) {
  const entries = entriesOf(storage.settings()), found = entries.filter(entry => over(entry) && !entry.gone && !entry.said).map(entry => entry.url);
  if (found.length) write(storage, entries.map(entry => (found.includes(entry.url) ? {...entry, said: true} : entry)));
  return found;
}
