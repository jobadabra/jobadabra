// The one reporter of a problem the app notices by itself: a state that cannot be, a silent press, a person who struggles. The checks call only this; it sends a technical report of kind "problem" right away: at once, or in the send already running, which takes it when it ends (lib/telemetry.js flush re-reads its queue).
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"): spec docs/superpowers/specs/2026-12-21-catch-problems-first.md.
// Invariants:
//   - only words from the lists here and in flow-health.js FLOWS, whole numbers and the random attempt id leave; an unknown code or button is "other", any other unknown value is dropped;
//   - one report per attempt and cause, kept across a restart; at most 20 a day per install; nothing sent or written while Technical reports are off;
//   - it never throws into its caller and never waits. `key` (which application) stays in this computer's own file.
// Guard: test/guards/privacy/problem-report.test.js. The site keeps the same fields (jobadabra-web shared/problem-report.js clean).
import {CHECKS} from '../renderer/state-checks.js';
import {applyFlowWatch} from './apply-flow-watch.js';
import {FLOWS, TRAIL} from './flow-health.js';
import {log} from './log.js';

export const SIGNALS = ['state', 'silent', 'struggle'];
export const STRUGGLES = ['repeat', 'circle'];   // the same button pressed 3 times in 30 s; the same panel opened and closed 3 times in a minute
export const BUTTONS = ['apply', 'continue', 'answer', 'use', 'send', 'cancel', 'stop', 'update', 'panel-job', 'panel-session', 'panel-review', 'panel-notices'];   // the four side panels stand here for a circle (renderer/pages/panel-watch.js)
export const DAY_CAP = 20;
const FILE = 'problems-told.json', KEPT = 500, STEPS = new Set(Object.values(FLOWS).flatMap(flow => flow.steps));
const whole = value => Number.isInteger(value) && value >= 0 && value < 1e6;
const listed = (list, value) => (list.includes(value) ? value : 'other');
const cleanTrail = trail => (Array.isArray(trail) ? trail : []).filter(pair => Array.isArray(pair) && whole(pair[1])).slice(-TRAIL).map(([step, seconds]) => [STEPS.has(step) ? step : 'other', seconds]);

// The words a signal's code may be: a state's check lists its own, a struggle has two, a silent press none.
const codesOf = said => (said.signal === 'state' ? CHECKS[said.check] : said.signal === 'struggle' ? STRUGGLES : []);

/** The fields that may leave, or null for no known signal, or a state with no known check. Pure. */
export function cleanProblem(said) {
  if (!SIGNALS.includes(said?.signal)) return null;
  const state = said.signal === 'state';
  if (state && !(typeof said.check === 'string' && Object.hasOwn(CHECKS, said.check))) return null;
  const out = {signal: said.signal};
  if (state) out.check = said.check;
  if (said.code) out.code = listed(codesOf(said), said.code);
  if (said.button) out.button = listed(BUTTONS, said.button);
  if (typeof said.flow === 'string' && Object.hasOwn(FLOWS, said.flow)) out.flow = said.flow;
  if (out.flow ? FLOWS[out.flow].steps.includes(said.step) : STEPS.has(said.step)) out.step = said.step;
  if (typeof said.attempt === 'string' && /^[a-z0-9]{8}$/.test(said.attempt)) out.attempt = said.attempt;
  for (const name of ['seconds', 'n']) if (whole(said[name])) out[name] = said[name];
  if (['sqlite', 'notion', 'server'].includes(said.store)) out.store = said.store;
  const trail = cleanTrail(said.trail);
  if (trail.length) out.trail = trail;
  return out;
}

/** `record(kind, fields)` and `flush()` are lib/telemetry.js's, `enabled()` the Technical reports switch. -> report(said), true when it was sent. */
export function createProblemReporter({storage, record, flush, enabled, now = Date.now}) {
  const load = () => { try { const kept = JSON.parse(storage.readText(FILE) || '{}'); return {day: kept.day || '', n: kept.n || 0, told: Array.isArray(kept.told) ? kept.told : []}; } catch { return {day: '', n: 0, told: []}; } };
  return said => {
    try {
      const fields = enabled() ? cleanProblem(said) : null;
      if (!fields) return false;
      const kept = load(), day = new Date(now()).toISOString().slice(0, 10), n = kept.day === day ? kept.n : 0;
      const cause = [said.key || fields.attempt || day, fields.signal, fields.check, fields.button, fields.code].map(part => part || '').join('|');
      if (n >= DAY_CAP || kept.told.includes(cause)) return false;
      storage.writeText(FILE, JSON.stringify({day, n: n + 1, told: [...kept.told, cause].slice(-KEPT)}));   // first: a report that cannot be remembered is not sent, or it would go out at every draw
      record('problem', fields);
      Promise.resolve(flush()).catch(() => {});
      return true;
    } catch { return false; }
  };
}

// The one reporter of this app (started by lib/telemetry-handlers.js once reporting is on); without it nothing is sent, as in demo mode and in tests.
let reporter = null;
/** Starts this app's reporter with createProblemReporter's deps; null stops it. */
export const startProblemReports = deps => { reporter = deps ? createProblemReporter(deps) : null; };
/** A problem a check of the window found (`said.key`: its session). The flow attempt it belongs to is added here; the app's own log keeps the line, reports on or off. -> true when it was sent. */
export function reportProblem(said) {
  try {
    const key = String(said?.key || ''), full = {...applyFlowWatch.about(key), ...said, key}, fields = cleanProblem(full);
    if (!fields) return false;
    log('problem', 'a state that cannot be', {session: key, ...fields});
    return reporter?.(full) || false;
  } catch { return false; }
}
