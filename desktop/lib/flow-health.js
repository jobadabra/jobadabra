// Flow health: each attempt at a key flow (Connect Gmail, Connect Google, AI setup, the CV import, Apply, Find jobs, Tailor CV and its letter, the kit, Check Gmail, the extension) reports one start and how it ended, so a flow that fails or hangs is seen without the person telling us.
// Why (12 Dec 2026, owner, after a tester's Connect Gmail "got stuck": "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting
// it to us?"): the outcome went only to the app's own log, and a hang cut off by a quit went nowhere. Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md.
// Goes out as a technical report of kind "flow" (the site's table and alert) and as PostHog's flow_start / flow_end, both only while Technical reports are on.
// Invariants:
//   - only a flow, a route, a step, an outcome and a reason from the lists here, seconds, and a random attempt id leave; any other reason is "other", never its text;
//   - an attempt sends one start and one end; only one that finishes after it was called abandoned sends a second end, and the last end counts (the site's rule); a late Cancel is not one;
//   - a failed or abandoned end carries the attempt's last ten steps with the seconds between them (`trail`, to the site only) and is sent right away (at once, or at the end of the send already running);
//   - reporting never changes, delays or breaks the flow: every send and file write is caught.
// Guard: test/unit/main/flow-health.test.js.
import {beginTry, endTry, stepTry} from './connect-tries.js';
import crypto from 'node:crypto';
import {awakeNow, sleptMs} from './awake.js';

const MIN = 60_000;
/** flow -> its steps in order, its own reason codes, and the time after which an attempt with no end is abandoned: longer than the flow's own time limit, so only a hang reaches it. */
export const FLOWS = {
  gmail: {steps: ['prepare', 'link', 'browser', 'consent', 'save'], limitMs: 12 * MIN,   // lib/gmail-truto.js WAIT_MS is 10 min
    reasons: ['site', 'browser', 'timeout', 'account', 'missing', 'password', 'refused', 'all-mail', 'offline', 'unreachable']},
  google: {steps: ['browser', 'consent', 'save'], limitMs: 7 * MIN,   // the engine waits 5 min for Google's answer (src/sources/google_auth.py)
    reasons: ['no-app', 'timeout', 'unreachable', 'refused', 'missing', 'token', 'check']},   // lib/google-connect-handlers.js ENDINGS
  ai: {steps: ['install', 'sign-in', 'verify'], limitMs: 12 * MIN,   // lib/plan-install.js HANG_GUARD_MS: an install may take 10 min
    reasons: ['timeout', 'offline', 'blocked', 'not-found', 'unsupported', 'opened-page', 'refused', 'unreachable', 'free-failed',
      'nothing', 'elsewhere', 'app-only', 'broken', 'too-old', 'checking', 'needs-git', 'check-failed', 'sign-in']},   // this line: the lib/plan-readiness.js states that are not ready
  cv: {steps: ['convert', 'save', 'read'], limitMs: 15 * MIN, reasons: ['no-ai', 'refused', 'limit']},   // lib/setup-handlers.js chooseCv; the reading goes on after the upload returned
  apply: {steps: ['open', 'take', 'fill'], limitMs: 10 * MIN,   // lib/apply-flow-watch.js; a form tab nobody took says nothing, so only this limit tells it
    reasons: ['no-browser', 'account', 'by-email', 'told', 'no-form', 'nothing-filled', 'unclear', 'site-broken', 'extension-stopped']},
  batch: {steps: ['prepare', 'start'], limitMs: 90 * MIN, reasons: ['form-check', 'no-browser', 'not-prepared', 'not-read', 'not-saved', 'none-to-start']},   // lib/batch-flow.js; up to 16 kits are drafted first, one at a time
  'batch-open': {steps: ['press', 'open'], limitMs: 95 * MIN, reasons: ['never-opened', 'none-to-start', 'form-check'], notes: ['ready', 'prepared']},   // lib/open-flow.js: the press until the first form opens; kits and CVs may be made first
  continue: {steps: ['press', 'open'], limitMs: 5 * MIN, notes: ['kept', 'fresh', 'running'],   // lib/open-flow.js: Continue and Fill it again
    reasons: ['answers-lost', 'answers-offered', 'never-opened', 'browser-silent', 'not-saved', 'not-read', 'run-unreadable', 'no-session', 'no-browser', 'no-room', 'sent-unsure', 'linkedin-paused', 'held', 'not-eligible']},
  check: {steps: ['solved', 'fill'], limitMs: 30 * MIN, reasons: ['check-again', 'still-asked', 'no-form', 'judgment-unavailable', 'page-unavailable', 'no-progress', 'ai-stopped']},   // lib/check-resume.js: from a check the person solved in the app until the fill went on
  background: {steps: ['queue', 'fill', 'ready', 'send'], limitMs: 150 * MIN, notes: ['send-slow'],   // the person's own wait before a send is up to 120 min (renderer/apply-settings-model.js LIMITS.waitMin)
    reasons: ['never-started', 'not-started', 'run-unreadable', 'not-saved', 'cloud', 'no-form', 'incomplete-or-uncertain', 'page-changed-or-incomplete', 'submission-outcome-unknown', 'attempt-already-reserved', 'browser-session-unavailable', 'judgment-unavailable', 'page-unavailable', 'page-moved', 'submit-not-pressed',
      'captcha-preflight', 'captcha-runtime',   // words-ok: our own hand-off reason ids, not page knowledge
      'bot-check-unknown', 'not-eligible', 'send-not-allowed-here', 'needs-user', 'review-requested', 'opened-in-browser', 'sign-in-required', 'linkedin-not-confirmed', 'linkedin-send-off', 'linkedin-send-paused',
      // Why (16 Dec 2026, install on 0.9.62, Flow health "fill: other ×3"): the run's own endings (lib/background-apply-store.js FINISHED_REASONS) were missing, so a fill that stood still
      // for 10 minutes (an AI that never answered) said "other"; the codes of the review and Send follow them, and since 23 Dec 2026 (APP-73) 'kit-unread', a fill stopped because the job's answers could not be read. Guard: test/unit/main/apply-flow-watch.test.js.
      'kit-unread', 'review-page-silent', 'review-no-answers', 'review-answer-unread', 'review-correction-refused', 'send-form-changed', 'send-slow',   // lib/review-answers.js: the review before Send
      'no-progress', 'ai-stopped', 'app-updated', 'posting-gone', 'filled-on-server', 'server-needs-you']},
  search: {steps: ['search', 'score'], limitMs: 60 * MIN, reasons: ['went-quiet', 'not-delivered', 'offline', 'no-jobs', 'nothing-scored']},   // lib/search-flow.js; the engine's own watchdog stops a run after 45 min (lib/pipeline-run.js LIMITS)
  tailor: {steps: ['cv', 'posting', 'write', 'check', 'print'], limitMs: 45 * MIN,   // lib/tailor-flow.js; up to three AI calls of 10 min each (lib/ai/cli-base.js TIMEOUT_MS): the CV read, the tailoring, its second try
    reasons: ['no-ai', 'no-cv', 'no-posting', 'refused', 'limit', 'signed-out', 'needs-git', 'did-not-start'],
    // An ok end's note: the CV came from the template, and why (lib/cv-inplace-run.js CODES), so installs that never get their own design are counted (16 Dec 2026).
    notes: ['template-no-pdf', 'template-not-read', 'template-unreadable', 'template-no-text', 'template-few-bullets', 'template-nothing-found', 'template-write-failed', 'template-no-reader']},
  letter: {steps: ['posting', 'write', 'print'], limitMs: 25 * MIN, reasons: ['no-posting', 'refused', 'limit', 'signed-out', 'needs-git', 'did-not-start']},
  kit: {steps: ['draft'], limitMs: 60 * MIN, reasons: ['no-posting', 'offline', 'ai-limit', 'ai-not-ready', 'slept']},   // lib/everyday-flows.js, with mail and extension; the engine's own watchdog stops a run after 45 min
  mail: {steps: ['read'], limitMs: 60 * MIN, reasons: ['not-connected', 'ai-limit', 'ai-not-ready', 'google-expired', 'offline', 'unreachable', 'ai-unusable', 'slept']},
  cancel: {steps: ['close', 'store'], limitMs: 5 * MIN, reasons: ['store-refused', 'form-not-closed']},   // lib/ending-flow.js, with dismiss; seconds as a rule, but Cancel all writes the store one job at a time
  dismiss: {steps: ['close', 'store'], limitMs: 5 * MIN, reasons: ['store-refused', 'form-not-closed']},
  // A connection's try (lib/connect-tries.js keeps its end for the person's Report button).
  'linkedin-jobs': {steps: ['sign-in', 'save'], limitMs: 15 * MIN, reasons: ['timeout', 'load-failed', 'popup-ended', 'needs-signin', 'not-kept', 'no-keychain', 'no-browser']},
  notion: {steps: ['connect'], limitMs: 15 * MIN, reasons: ['timeout', 'browser', 'stale-answer']},
  telegram: {steps: ['press-start'], limitMs: 15 * MIN, reasons: ['refused', 'no-notion', 'timeout']},
  cloud: {steps: ['set-up'], limitMs: 30 * MIN, reasons: ['refused', 'no-notion', 'timeout']},
  'tg-cloud': {steps: ['set-up'], limitMs: 15 * MIN, reasons: ['no-notion']},
  update: {steps: ['check', 'download', 'verify', 'install', 'restart'], limitMs: 30 * MIN, reasons: ['terminated', 'no-space', 'offline', 'signature', 'timeout', 'no-installer', 'still-old'],   // lib/app-updates.js startInstall; the quit that puts the new version in place ends it as a handoff, and the next start says ok or still-old (lib/update-flow.js)
    notes: ['installed']},
  'update-check': {steps: ['check'], limitMs: 5 * MIN, reasons: ['unreachable', 'server', 'no-installer', 'signature'], notes: ['offered']},   // lib/update-check-report.js: a version found (once), a failed look (at most daily)
  answer: {steps: ['save'], limitMs: 5 * MIN, reasons: ['refused', 'unavailable', 'gone', 'not-found', 'menu-armed', 'not-taken']},   // lib/answer-flow.js: the person's Use and Continue filling; ok only when the field holds the value afterwards
  extension: {steps: ['store', 'connect'], limitMs: 30 * MIN, reasons: ['no-browser']},   // adding it takes a minute; the site alerts only when the rate falls (many decide not to)
};
export const OUTCOMES = ['ok', 'failed', 'cancelled', 'handoff', 'abandoned'];   // the site's shared/flow-report.js OUTCOMES: the same words
const COMMON = ['failed', 'no-answer', 'app-closed', 'other'];
/** How many steps a trail keeps. */
export const TRAIL = 10;   // the site's shared/flow-report.js cleanTrail keeps as many
const OPEN_FILE = 'flow-open.json';   // the attempts running now, so the next start can tell the ones a quit cut off

const quietly = work => { try { return work(); } catch { return undefined; } };
/** What a start answers while nothing is reported (no tracker, reports off). */
export const NO_ATTEMPT = {step() {}, end() {}};
const newId = () => Array.from(crypto.randomBytes(8), byte => (byte % 36).toString(36)).join('');

/**
 * The tracker of one app run. `record(kind, fields)` is lib/telemetry.js, `track(name, props)` PostHog's (lib/analytics.js), `flush()` sends the queue now, `enabled()` the Technical reports switch.
 * Creating it reports the attempts the last run left open. -> {start(flow, route) -> {step(name), end(outcome, reason), about()}}; neither ever throws.
 */
export function createFlowHealth({storage, version, record, track, flush = () => {}, enabled = () => true, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout}) {
  const open = new Map();   // attempt id -> {flow, route, attempt, step, version, trail: [[step, seconds since the one before]]}
  const save = () => quietly(() => storage.writeText(OPEN_FILE, JSON.stringify([...open.values()])));
  const send = (act, {flow, route, attempt, step, version: ran, trail = []}, {slept_s, ...fields} = {}) => {
    const bad = ['failed', 'abandoned'].includes(fields.outcome);
    const said = Object.fromEntries(Object.entries({flow, route, attempt, ...(act === 'end' ? {...fields, step} : {})}).filter(([, value]) => value !== undefined && value !== ''));
    // `version`: the one that ran the attempt, not the one that tells it after an update. `mailTold`: that version's Technical reports words say we see the e-mail address when a main step fails; only then
    // does our alert name it (owner, 15 Dec 2026), so an attempt left by an older version goes without it. Never to PostHog.
    quietly(() => record('flow', {act, ...said, version: ran, ...(ran === version ? {mailTold: true} : {}), ...(slept_s === undefined ? {} : {slept_s}), ...(bad && trail.length ? {trail} : {})}));
    quietly(() => track(`flow_${act}`, {...said, flow_version: ran}));
    if (bad) quietly(() => Promise.resolve(flush()).catch(() => {}));
  };
  const reasonOf = (flow, reason) => (!reason || COMMON.includes(reason) || FLOWS[flow].reasons.includes(reason) ? reason : 'other');

  const stepOf = (flow, step) => (FLOWS[flow].steps.includes(step) ? step : '');
  const keptTrail = ({flow, trail}) => (Array.isArray(trail) ? trail : []).filter(pair => Array.isArray(pair) && stepOf(flow, pair[0]) && Number.isInteger(pair[1]) && pair[1] >= 0).slice(-TRAIL).map(([step, seconds]) => [step, seconds]);
  const left = quietly(() => JSON.parse(storage.readText(OPEN_FILE) || '[]'));
  const cut = (Array.isArray(left) ? left : []).filter(item => item && Object.hasOwn(FLOWS, item.flow) && /^[a-z0-9]{8}$/.test(item.attempt));
  if (cut.length) {
    save();
    if (quietly(enabled)) for (const item of cut) send('end', {...item, step: stepOf(item.flow, item.step), trail: keptTrail(item)}, {outcome: 'abandoned', reason: 'app-closed'});
  }

  return {
    start(flow, route) {
      if (!Object.hasOwn(FLOWS, flow) || !quietly(enabled)) return NO_ATTEMPT;
      const item = {flow, route, attempt: newId(), step: '', version, trail: []}, began = now();
      const sleepAtStart = sleptMs(began), deadline = awakeNow(began) + FLOWS[flow].limitMs;
      let ended = false, hung = false, timer, stepAt = began;
      const timing = () => {
        const at = now();
        return {seconds: Math.round((at - began) / 1000), slept_s: Math.round(Math.max(0, sleptMs(at) - sleepAtStart) / 1000)};
      };
      open.set(item.attempt, item);
      save();
      send('start', item);
      const arm = ms => { timer = setTimer(expire, ms); timer?.unref?.(); };
      const expire = () => {
        // Why (20 Dec 2026, owner; the kit: 24 Dec 2026, A289; a search: 31 Dec 2026, abandoned after 2 awake minutes of 344): it can have almost no awake time to finish when its timer fires on waking.
        const left = ['mail', 'kit', 'search'].includes(flow) ? deadline - awakeNow(now()) : 0;
        if (left > 0) { arm(left); return; }
        hung = true;
        open.delete(item.attempt);
        save();
        send('end', item, {outcome: 'abandoned', reason: 'no-answer', ...timing()});
      };
      arm(FLOWS[flow].limitMs);
      return {
        step(name) {
          if (ended || name === item.step || !stepOf(flow, name)) return;   // a form reports its step again and again: only a change is a step
          const at = now();
          item.step = name;
          item.trail = [...item.trail, [name, Math.max(0, Math.round((at - stepAt) / 1000))]].slice(-TRAIL);
          stepAt = at;
          if (open.has(item.attempt)) save();
        },
        about: () => ({flow, attempt: item.attempt, step: item.step, trail: item.trail}),
        end(outcome, reason = '') {
          if (ended || !OUTCOMES.includes(outcome)) return;
          ended = true;
          if (hung && outcome === 'cancelled') return;   // closing a tab that hung for its whole limit is how a hang ends: as the last end it would hide it (12 Dec 2026, Gitar on #4619)
          clearTimer(timer);
          if (open.delete(item.attempt)) save();
          send('end', item, {outcome, reason: outcome === 'ok' ? (FLOWS[flow].notes?.includes(reason) ? reason : '') : reasonOf(flow, reason), ...timing()});   // an ok end keeps only its flow's own notes
        },
      };
    },
  };
}

// The one tracker of this app (started by lib/telemetry-handlers.js once reporting is on); without it every call is a no-op, as in demo mode and in tests.
let tracker = null;
/** Starts this app's tracker with createFlowHealth's deps; null stops it. */
export const startFlowHealth = deps => { tracker = deps ? quietly(() => createFlowHealth(deps)) || null : null; };
/** One attempt that ends by what the app sees later, not by a promise (lib/apply-flow-watch.js). -> {step(name), end(outcome, reason)}; a no-op without a tracker. */
export const startAttempt = (flow, route) => trying(flow, tracker?.start(flow, route), route);

// A connection's try is also kept for the person's own Report button (lib/connect-tries.js), whether or not technical reports are on.
const CONNECTIONS = new Set(['gmail', 'google', 'ai', 'linkedin-jobs', 'notion', 'telegram', 'cloud', 'tg-cloud', 'extension']);
function trying(flow, started, route) {
  const attempt = started || NO_ATTEMPT;
  if (!CONNECTIONS.has(flow)) return attempt;
  const mine = beginTry(flow, {attempt: attempt.about?.().attempt, route});
  return {...attempt, reported: !!started,
    step(name) { stepTry(flow, mine, name); attempt.step(name); },
    end(outcome, reason = '') { endTry(flow, mine, outcome, reason); attempt.end(outcome, reason); },
  };
}

/**
 * Runs one attempt at `flow`: `work(attempt)` does it, calls attempt.step(name) on its way, and resolves the app's usual {ok, code}. Its answer (or its error) is passed on as it is.
 * ok is a success, code "cancelled" the person's Cancel, `handoff` the person's turn (never counted as a failure), any other code a failure with that reason.
 * `read(answer)` gives those fields for an answer of another shape.
 */
export async function trackFlow(flow, route, work, read = answer => answer) {
  const attempt = startAttempt(flow, route);
  try {
    const answer = await work(attempt);
    const said = read(answer);
    if (said?.ok) attempt.end('ok');
    else if (said?.code === 'cancelled') attempt.end('cancelled');
    else attempt.end(said?.handoff ? 'handoff' : 'failed', said?.code || 'failed');
    return answer;
  } catch (error) { attempt.end('failed', 'failed'); throw error; }
}
