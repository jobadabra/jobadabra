// Turns what the move's engine prints (lib/home-move.js pass) into what "Moving your data" shows: one number for the whole move, its four steps, what is finished and when something last happened.
// Why (2 Jan 2027, the owner's first move): the bar stood at 99, then began again at 1 for the second comparison. "Looks like process started from scratch."
// Invariants: the number never goes back, whatever order the lines come in, and never says 100 (the answer does); an unknown part changes nothing; a remaining time is given only from
// a pace measured in this part. Kept beside the move, not in the window, so a window opened again shows the same. Guard: test/unit/main/move-story.test.js.

// [the engine's part, its name in the window, its share of one look], in the order the engine goes through them (src/stores/move.py _rounds).
const PARTS = [['account', 'account', 3], ['applications', 'applications', 12], ['matches', 'matches', 16], ['events', 'other', 5], ['interviews', 'other', 5], ['insights', 'other', 6], ['employers', 'other', 6],
  ['agent_runs', 'other', 20], ['cron_runs', 'other', 6], ['texts', 'texts', 3], ['cvs', 'files', 6], ['files', 'files', 6], ['job_files', 'jobFiles', 6]];
export const STEPS = ['copy', 'files', 'last'];
const FILES_FROM = PARTS.findIndex(([entity]) => entity === 'cvs');
const STRETCH = [[0, 70], [70, 85], [85, 99]];   // of the bar, for each step
const PACE_MS = 20_000, WINDOW_MS = 60_000, WORTH_MS = 60_000;   // a pace is measured over 20 s to 2 min; less than a minute left is not worth a line

const weigh = (from, to) => PARTS.slice(from, to).reduce((sum, [, , weight]) => sum + weight, 0);

/** How much of one part is behind: reading is most of it, as Notion is the slow side. While its length is not known, the rows seen so far still move it a little. */
function shareOf({done, total, reading, sending}) {
  const part = total ? Math.min(1, done / total) : 0;
  if (sending) return .85 + .15 * part;
  if (!reading) return .7 + .15 * (total ? part : 1);
  return total ? .1 + .6 * part : .1 * done / (done + 500);
}

/** One move's story. `stage('copying' | 'checking')` and `step(what pass() told)` go in; `now()` is what the window shows:
 * {percent, step: 0-2, stepSince, took: [ms a finished step lasted, or null], parts: the running step's lines [{name, state: 'done' | 'now' | 'waiting', done, total, checked, changed}], part, verb: 'reading' | 'moving' | 'sending' | 'waits' | '', done, total, finished: [[[name, count]] for each step before the last check], movedAt, aliveAt, dueAt}. */
export function moveStory({clock = Date.now} = {}) {
  let state = 'copying', at = -1, turn = 0, copied = false, percent = 0, step = 0, shown = {part: '', verb: '', done: 0, total: 0}, movedAt = clock(), aliveAt = movedAt, dueAt = 0, pace = null;
  const counts = new Map();   // the engine's part → how many, from the first look only: the later ones go through the same again
  const results = new Map(), took = STEPS.map(() => null);   // the engine's part → {checked, changed}, of the check; how long each finished step lasted
  let stepSince = movedAt;
  const go = next => { if (next === step) return; const now = clock(); took[step] = now - stepSince; [step, stepSince] = [next, now]; };
  /** One line for each part of the running step. `checked` and `changed` only in the last step, once every table of that part was compared with the account. */
  const lines = () => {
    const last = step === STEPS.length - 1, within = PARTS.filter(([entity], index) => entity !== 'account' && (last || (index >= FILES_FROM) === (step === 1)));
    return [...new Set(within.map(([, name]) => name))].map(name => {
      const its = within.filter(([, each]) => each === name).map(([entity]) => entity), compared = its.filter(entity => entity !== 'cvs');
      const known = last && compared.every(entity => results.has(entity)), running = shown.part === name;
      const over = last ? known : PARTS.findLastIndex(([, each]) => each === name) < at;
      const sum = key => (known ? compared.reduce((total, entity) => total + results.get(entity)[key], 0) : null);
      const count = over ? compared.reduce((total, entity) => total + (counts.get(entity) || 0), 0) : 0;
      return {name, state: over ? 'done' : running ? 'now' : 'waiting', done: running && !over ? shown.done : count, total: running && !over ? shown.total : count, checked: sum('checked'), changed: sum('changed')};
    });
  };

  const measure = (key, done, total) => {
    const now = clock();
    if (pace?.key !== key || done < pace.done) pace = {key, at: now, done, before: null};
    else if (now - pace.at >= WINDOW_MS) pace = {key, at: now, done, before: pace};
    const from = pace.before && now - pace.at < PACE_MS ? pace.before : pace, took = now - from.at, got = done - from.done;
    const left = total && took >= PACE_MS && got > 0 ? (total - done) * took / got : 0;
    dueAt = left >= WORTH_MS ? now + left : 0;
  };

  const place = told => {
    const first = turn === 0 && !told.again && (state === 'copying' || !copied);
    go(first ? (at >= FILES_FROM ? 1 : 0) : STEPS.length - 1);
    const [from, to] = STRETCH[step], begin = step === 1 ? FILES_FROM : 0, end = step === 0 ? FILES_FROM : PARTS.length;
    const inside = (weigh(begin, at) + PARTS[at][2] * shareOf(told)) / weigh(begin, end);
    const looks = first ? 0 : Math.max(0, state === 'copying' || !copied ? turn - 1 : turn);   // the last check is one look; one begun again (a press on the iPhone, the way back) takes
    const reach = count => to - (to - from) / 4 ** count;   // three quarters of what is left, so the number still moves
    const low = first ? from : reach(looks), wide = first ? to - from : reach(looks + 1) - low;
    percent = Math.max(percent, Math.min(99, Math.floor(low + inside * wide)));
    return first;
  };

  return {
    stage(next) {
      if (next === 'checking' && state === 'checking') { turn++; results.clear(); }   // a press on the iPhone began the last check again
      else turn = 0;
      if (next === 'checking' && state === 'copying') { copied = at >= 0; if (copied) { go(STEPS.length - 1); percent = Math.max(percent, STRETCH[step][0]); } }
      [state, at, pace, dueAt, movedAt, aliveAt] = [next, -1, null, 0, clock(), clock()];
      shown = {part: '', verb: '', done: 0, total: 0};
    },
    step(told) {
      aliveAt = clock();
      if (told.alive) return;
      if (told.waits) { shown = {part: '', verb: 'waits', done: 0, total: 0}; [dueAt, pace, movedAt] = [0, null, aliveAt]; return; }
      const index = PARTS.findIndex(([entity]) => entity === told.entity);
      if (index < 0) return;
      if (told.checked !== undefined) { results.set(told.entity, {checked: told.checked, changed: told.changed}); movedAt = aliveAt; return; }
      if (index < at) turn++;
      at = index;
      const verb = told.sending ? 'sending' : told.reading ? 'reading' : 'moving', {done = 0, total = 0} = told, first = place(told);
      if (first && total && !told.sending && told.entity !== 'cvs') counts.set(told.entity, total);
      movedAt = aliveAt;
      measure(`${turn} ${told.entity} ${verb} ${total}`, done, total);
      shown = {part: PARTS[at][1], verb, done, total};
    },
    now() {
      const finished = [[], []];
      for (const name of new Set(PARTS.map(([, each]) => each))) {
        const its = PARTS.filter(([, each]) => each === name).map(([entity]) => entity), last = PARTS.findLastIndex(([, each]) => each === name);
        const count = its.reduce((sum, entity) => sum + (counts.get(entity) || 0), 0), over = step > 1 || (step === (last >= FILES_FROM ? 1 : 0) && last < at) || (step === 1 && last < FILES_FROM);
        if (count && over) finished[last >= FILES_FROM ? 1 : 0].push([name, count]);
      }
      return {percent, step, stepSince, took: [...took], parts: lines(), ...shown, finished, movedAt, aliveAt, dueAt};
    },
  };
}
