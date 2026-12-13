// Work that quitting must not cut off half-way: an export, a Notion workspace being built, archived or filled, Always on or the Telegram buttons
// being set up, a CV or an interview being saved. The quit check (lifecycle.js) names it and offers to wait (6 Oct 2026: the app closed during an
// export without asking). Searches, queued tasks and Apply sessions have their own tracking (pipeline, terminals).
const running = new Map();
let next = 0, waiters = [], failed = [];

// Runs work() and keeps `label` in the list while it runs; returns what work() returns (or throws what it throws).
export function during(label, work) {
  const id = ++next;
  running.set(id, label);
  const fail = () => { failed = [...failed, {label, at: Date.now()}].slice(-20); };   // for "Quit when done": the app stays open when what it waited for failed (owner, 13 Dec 2026)
  return Promise.resolve().then(work).then(result => { if (result?.ok === false && result.error && !result.cancelled) fail(); return result; }, error => { fail(); throw error; }).finally(() => {
    running.delete(id);
    if (!running.size) { const done = waiters; waiters = []; done.forEach(resolve => resolve()); }
  });
}

// What is running now, once each ("Exporting your data").
export const labels = () => [...new Set(running.values())];

export const whenDone = () => running.size ? new Promise(resolve => waiters.push(resolve)) : Promise.resolve();

/** The labels of what failed (threw, or answered {ok: false, error}; a closed file dialog or a Cancel is no failure) since `at` (ms). */
export const failedSince = at => [...new Set(failed.filter(entry => entry.at >= at).map(entry => entry.label))];
