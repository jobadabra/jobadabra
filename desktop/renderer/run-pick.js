// Which run the one run panel shows (drawer and Actions → Runs; owner, 25 Oct 2026): the run picked stays picked while it goes queued → running → done,
// and a generic "Details" opens the running task, else the next queued one, else the latest finished run. Pure; guarded by test/unit/renderer/run-view.test.js.
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
export const idOf = run => (run?.id == null ? '' : String(run.id));

// The run a generic "Details" opens (never a switch of a panel already open: the caller keeps its id).
export function defaultRun({running = null, queued = [], runs = []} = {}) {
  if (running) return {...running, live: true};
  if (queued.length) return {...queued[0], waiting: true, place: 1};
  return runs[0] || null;
}

// The run behind a kept selection, wherever it is now: still queued (its ticket id), running, or finished. A queued ticket that started is the run
// whose `ticket` it was (lib/pipeline-queue.js keeps it on the record), so a run picked while queued stays picked once it runs and ends.
export function findRun({running = null, queued = [], runs = []} = {}, selected) {
  if (selected == null || selected === '') return null;
  const id = String(selected);
  const at = queued.findIndex(ticket => idOf(ticket) === id);
  if (at >= 0) return {...queued[at], waiting: true, place: at + 1};
  if (running && (idOf(running) === id || String(running.ticket ?? '') === id)) return {...running, live: true};
  return runs.find(run => idOf(run) === id) || runs.find(run => String(run.ticket ?? '') === id) || null;
}

// A press that starts a task picks that task before the app has a run for it (owner, 22 Dec 2026, live 0.9.94: "clicking check gmail, open the bottom drawer, but with the preivous activity. instead of focusing the new one,
// just started"): 'starting:<kind>:<pressed at>' is shown as "Starting", then becomes the running or queued run of that kind, or one that started since.
// WAIT_MS: a run that never appears gives the panel back to the default. SKEW_MS: a run recorded by GitHub's clock.
const STARTING = 'starting:', WAIT_MS = 60000, SKEW_MS = 5000;
export const startingRun = (kind, at = Date.now()) => `${STARTING}${kind}:${at}`;

function pickStarting(data, token, now) {
  const [, kind, at] = token.split(':'), {running = null, queued = [], runs = []} = data;
  const place = queued.findIndex(ticket => ticket.kind === kind);
  const real = running?.kind === kind ? {...running, live: true} : place >= 0 ? {...queued[place], waiting: true, place: place + 1}
    : runs.find(run => run.kind === kind && Date.parse(run.startedAt) >= Number(at) - SKEW_MS);
  if (real) return {run: real, keep: idOf(real)};
  if (now - Number(at) >= WAIT_MS) return {run: defaultRun(data), keep: null};
  return {run: {id: token, kind, trigger: 'you', live: true, starting: true, step: t('pagesJobs.starting'), startedAt: new Date(Number(at)).toISOString(), log: []}, keep: token};
}

// The run the panel shows: the picked one, else the default. The id to keep is the run's own once its ticket started.
export function pickRun(data, selected, now = Date.now()) {
  if (String(selected ?? '').startsWith(STARTING)) return pickStarting(data, String(selected), now);
  const found = findRun(data, selected);
  const run = found || defaultRun(data);
  return {run, keep: found ? idOf(found) : selected ?? null};
}

// What a queued run waits for, in words, and its place when there is more than one in the queue (the queue runs one at a time, in order).
export function queueWords(run, {running = null, queued = []} = {}, nameOf = kind => kind) {
  if (!run?.waiting) return {waiting: '', place: ''};
  const before = run.place > 1 ? queued[run.place - 2] : running;
  return {waiting: before ? t('helperState.waitingTaskFinish', {task: nameOf(before.kind)}) : t('helperState.waitingStart'),
    place: queued.length > 1 ? t('helperState.queuePosition', {index: run.place, total: queued.length}) : ''};
}
