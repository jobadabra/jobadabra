// The background Apply store's calls: how many run at once, whose job goes first, and what this app itself last read or wrote of each run, so its own steps do not read it back.
// Why (27, 21 Dec 2026, the owner's app.log after the restart to 0.9.85): 78 look-ups and 78 reads for 23 writes in 6 minutes, 2-4 s each, in one line for all 7 forms: the form the person waited for was ready after 4 min 36 s,
// and their confirmed Send was saved 7 s after the site said so.
// Invariants: this app is the one writer of a run (background-apply-controller.js); what is remembered is used by a step of the app's own fill only. Every press, and whatever starts, moves, reopens or ends a run by the person's word,
// reads the store itself (background-apply-store.js says `known` at each step that does not). A write that failed is forgotten, so the next step reads. Guard: test/unit/main/background-apply-lane.test.js.

export const CALLS = 3;   // store calls in flight at once: each starts the engine, and a Notion store paces ~3 requests a second for every process (src/notion/pace.py); more in flight only queue there (coordinator 27)
export const KNOWN_MS = 5 * 60 * 1000;   // a fill's steps follow each other within seconds; after a longer pause the store is read again

/** -> {run, calls() how many calls were made so far, front, isFront, app, state, noteApp, noteState, forget}. One per store. */
export function createStoreLane({now = Date.now} = {}) {
  const known = new Map(), waiting = [];   // known: job url -> {app, appAt, state, stateAt}
  let running = 0, made = 0, front = '';
  const entryOf = id => [...known.values()].find(each => each.app?.id === id);
  const isFront = ({url = '', app_id: id = ''} = {}) => !!front && (url === front || (!!id && known.get(front)?.app?.id === id));
  const fits = first => running < CALLS + (first ? 1 : 0);   // the person's job never waits behind three slow calls of the others
  const next = () => {
    const at = Math.max(0, waiting.findIndex(each => isFront(each.args)));   // asked now, not when it was queued: the person may have opened the form since
    if (!waiting.length || !fits(isFront(waiting[at].args))) return;
    running++; made++;
    waiting.splice(at, 1)[0].go();
    next();
  };
  /** Runs `work()`, one store call with `args`, when its turn comes. */
  const run = async (args, work) => {
    await new Promise(go => { waiting.push({args, go}); next(); });
    try { return await work(); } finally { running--; next(); }
  };
  const recent = at => now() - at < KNOWN_MS;
  return {
    run, calls: () => made, isFront: url => !!front && url === front,
    /** The job the person is at now (opened, continued, sent): its calls go first. */
    front: url => { front = String(url || ''); next(); },
    app: url => { const each = known.get(url); return each && recent(each.appAt) ? each.app : null; },
    state: id => { const each = entryOf(id); return each?.state && recent(each.stateAt) ? each.state : null; },
    noteApp: (url, app) => { known.set(url, {...known.get(url), app, appAt: now()}); },
    noteState: (id, state) => { const each = entryOf(id); if (each) Object.assign(each, {state, stateAt: now()}); },
    forget: id => { const each = entryOf(id); if (each) each.state = null; },
  };
}
