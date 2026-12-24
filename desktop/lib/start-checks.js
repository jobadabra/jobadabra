// The look at each form an earlier run of the app held, one per form however often it is asked for: the start-up sweep and the hidden browser's polls share it, and a poll goes on with the forms already looked at.
// Why (27, 21 Dec 2026, the owner's restart to 0.9.85): nothing opened until all 7 kept forms were read, saved and claimed, 51 s after the first one was ready to open.
// Invariant: a form whose look is under way (`pending`) is never handed to the browser: what the store holds of it (a press, a Stop) is not known yet. Guard: test/unit/main/start-checks.test.js.

const PATIENCE_MS = 1500;   // a poll waits this long, so a quick store still answers with every form at once

/** `check(item)` -> the state handed over, or null; `said(facts)` hears once how long the first form that comes back took to be handed to the browser, and after how many store `calls()`. -> {all(items, {later}) -> their answers in order, some(items): resolves when all are looked at or the patience is over, pending(id), opened(jobs, comesBack)}. */
export function createStartChecks({check, patience = PATIENCE_MS, said = () => {}, calls = () => 0, upMs = () => Math.round(process.uptime() * 1000)}) {
  const out = new Map();
  const one = (item, after = Promise.resolve()) => {
    if (!out.has(item.id)) out.set(item.id, after.then(() => check(item)).finally(() => out.delete(item.id)));
    return out.get(item.id);
  };
  // `later(item)`: looked at once the others are done, and pending until then. Why (24 Dec 2026, the owner's app.log): 14 forms were looked at side by side, 3 store calls at a time, so the 5 that come back waited 21 s for the 9 that do not.
  const all = (items, {later = () => false} = {}) => {
    let turn = Promise.allSettled(items.filter(item => !later(item)).map(item => one(item)));
    return Promise.all(items.map(item => {
      if (!later(item)) return one(item);
      const look = one(item, turn);
      turn = look.catch(() => {});   // one at a time: the forms opening now need the store's other places
      return look;
    }));
  };
  async function some(items) {
    if (!items.length) return;
    let timer;
    await Promise.race([all(items), new Promise(done => { timer = setTimeout(done, patience); })]);
    clearTimeout(timer);
  }
  let told = false;
  /** The poll hands `jobs` to the browser; `comesBack(session)`: one that a restart cut off. */
  const opened = (jobs, comesBack) => {
    const back = told ? 0 : jobs.filter(job => comesBack(job.session)).length;
    if (!back) return;
    told = true;
    said({forms: back, msSinceStart: upMs(), storeCalls: calls()});
  };
  return {all, some, opened, pending: id => out.has(id)};
}
