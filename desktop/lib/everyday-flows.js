// Flow health of three everyday flows: the application kit ("kit"), the Gmail check ("mail") and connecting the Chrome extension ("extension"). Each tells one start and how it ended (lib/flow-health.js).
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a kit or a check that failed was said only to that person, and an
// extension that never reached the app to nobody. Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (11-13).
// What counts: no internet, an AI plan at its limit, an AI or Google sign-in to renew are the person's turn (the app already tells them), not a failure; Stop is cancelled; "not eligible" is a finished kit.
// Invariants: only a code leaves, never a line of the log; the flows' own answers are passed on as they were.
// Guard: test/unit/main/everyday-flows.test.js.
import {featureUsed} from './feature-steps.js';
import {WAKE_SETTLE_MS} from './awake.js';
import {connected, noteTry} from './connect-tries.js';
import {FLOWS, NO_ATTEMPT, startAttempt, trackFlow} from './flow-health.js';
import {JOB_STOPPED, runFailure} from './run-failure.js';
import {MAIL_WORDS} from './run-result.js';

/** An engine run that failed with these lines: the person's connection (lib/run-failure.js), or a failure of ours. */
const crash = log => (runFailure({code: 1, tail: log}) ? {ok: false, code: 'failed'} : {ok: false, code: 'offline', handoff: true});

/** Drafts one kit: `run(said)` does it and its answer is passed on; it calls said(exit, lines, result) when the engine ended (exit null: the app ended it on purpose). `route`: you, or batch. */
export function trackKit(route, run) {
  let ending = {ok: false, code: 'failed'};
  const said = (exit, lines, result) => {
    if (exit === JOB_STOPPED) { ending = kitStop(result?.ai?.stopped); return; }
    ending = exit === 0 ? {ok: true} : exit === null ? {ok: false, code: 'cancelled'} : crash(lines);
  };
  return trackFlow('kit', route, attempt => { attempt.step('draft'); return run(said); }, () => ending);
}

// A stopped kit's result records the provider's verdict even if its sign-in check passed before drafting.
const LIMITS = new Set(['limit', 'freeLimit', 'credits', 'builtIn']);
const NEEDS_AI = new Set(['signedOut', 'refused', 'missing', 'tooOld', 'silent']);
function kitStop(reason) {
  if (LIMITS.has(reason)) return {ok: false, code: 'ai-limit', handoff: true};
  if (NEEDS_AI.has(reason)) return {ok: false, code: 'ai-not-ready', handoff: true};
  return {ok: false, code: 'no-posting'};
}

const SKIPS = Object.entries({spend: 'ai-limit', plan: 'ai-limit', claude: 'ai-not-ready', google: 'google-expired', offline: 'offline'});
const SILENT = 'unreachable';   // No answer from Gmail, Google or Notion while awake counts as a failure.
const UNUSABLE = 'ai-unusable';   // the AI answered and its answers could not be used (src/ai/mail_failure.py, APP-6H): nothing for the person to do either, a failure we must see
// Why (20 Dec 2026, Claude on #4995): a few seconds of sleep can overlap a real outage. Require enough sleep to use one Gmail request's time (src/sources/gmail_truto.py).
const MAIL_SLEEP_MS = 30_000;
/** A finished Gmail check's run record -> {outcome, reason}. `off`: Gmail is not connected; `problem`: why it read nothing (lib/run-result.js mailProblem). */
export function mailEnding(record) {
  const ending = mailReadEnding(record);
  // Why (20 Dec 2026, Claude on #4995): a check can fail long after an unrelated brief sleep; keep that outage visible.
  return record?.sleptMs >= MAIL_SLEEP_MS && record.awakeAfterSleepMs <= WAKE_SETTLE_MS && [SILENT, 'offline'].includes(ending.reason)
    ? {outcome: 'handoff', reason: 'slept'} : ending;
}

function mailReadEnding(record) {
  if (!record || record.stopped) return {outcome: 'cancelled', reason: ''};
  if (record.off) return {outcome: 'handoff', reason: 'not-connected'};
  if (record.problem) {
    if (Object.entries(MAIL_WORDS.claude).some(([key, words]) => key.startsWith('silent-') && words === record.problem)) return {outcome: 'failed', reason: SILENT};
    if (Object.values(MAIL_WORDS).some(words => words.unusable === record.problem)) return {outcome: 'failed', reason: UNUSABLE};
    const why = SKIPS.find(([key]) => Object.values(MAIL_WORDS).some(words => words[key] === record.problem))?.[1];
    return why ? {outcome: 'handoff', reason: why} : {outcome: 'failed', reason: 'failed'};
  }
  if (record.ok) return {outcome: 'ok', reason: ''};
  const {handoff, code} = crash(record.log || []);
  return {outcome: handoff ? 'handoff' : 'failed', reason: code};
}

/** One Gmail check: `begin()` when it really runs (a press that joined a running check never begins), `end(record)` with its run record. */
export function mailFlow(trigger) {
  let attempt = null;
  return {
    begin() { attempt = startAttempt('mail', ['you', 'schedule', 'telegram'].includes(trigger) ? trigger : 'other'); attempt.step('read'); },
    end(record) { try { const {outcome, reason} = mailEnding(record); attempt?.end(outcome, reason); } catch { /* a report never breaks a check */ } },
  };
}

let adding = null, addingAt = 0;   // the one "Add to Chrome" whose extension has not reached the app yet, and when it was pressed
/** "Add to Chrome" was pressed: `opened` says whether the store page opened, `seen` whether the extension already reached the app (then nothing is being connected). A second press goes on with the first,
 * but not past the flow's limit (the first was told as abandoned by then: a late success would hide it and the new try) nor when the first was not reported (reports were off). (Gitar on #4637) */
export function extensionPressed({opened, seen}, now = Date.now()) {
  if (seen) return;
  if (!adding || adding === NO_ATTEMPT || now - addingAt >= FLOWS.extension.limitMs) { adding = startAttempt('extension', 'store'); addingAt = now; }
  adding.step(opened ? 'connect' : 'store');
  if (!opened) { adding.end('failed', 'no-browser'); adding = null; }
  // Not connected yet is a stall until the extension checks in; the button shows only after a minute of it (renderer/connect-report-model.js).
  noteTry('extension', {step: opened ? 'connect' : 'store', reason: opened ? 'no-answer' : 'no-browser', stalled: opened, attempt: adding?.about?.().attempt}, now);
}
/** The person's extension reached the app (lib/server.js recordTabs, on every check-in): the press before it worked. */
export function extensionConnected() { adding?.end('ok'); adding = null; connected('extension'); featureUsed('extension'); }
