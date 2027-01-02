// Flow health of Apply, in Chrome ("apply") and in Jobadabra's browser ("background"): one start and one end per application, read from what the app already says about each session.
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a form the extension never took, or a fill
// that put nothing in, stayed on that person's card. Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (7/8).
// It only watches: the session list's changes (lib/terminals.js onChange, through lib/session-handlers.js watchSessions) and each form report (lib/review.js onState). Nothing in applying reads it.
// What counts:
//   - Chrome: worked = the form was reached and something was filled in. Nobody took the tab = abandoned at "open" (lib/flow-health.js limit).
//   - Background: starts when Jobadabra's browser takes the job from the queue; a job still queued after 10 minutes in which none was taken failed at "queue". Worked = ready for the person's review, or in Full automation the site's receipt.
//   - the person's turn (an account, a bot check, an e-mail application, a filled form with fields only the person can answer) is a hand-off; Stop and Cancel are cancelled; neither is a failure.
//     A form handed back by the check (incomplete_or_uncertain) is the person's turn once its form report shows something filled; with nothing filled a minute later it failed.
// Invariants: it never throws into its caller; no address, job, company or page text is read, only our own fixed codes (a code outside the flow's list is sent as "other").
// Guard: test/unit/main/apply-flow-watch.test.js.
import {startAttempt} from './flow-health.js';
import {sleptMs} from './awake.js';

const FRESH_MS = 60_000;       // a session older than this came back from an earlier run: no attempt of this one
const QUEUE_MS = 10 * 60_000;  // a job waits in the queue only while another one starts: none started in this time = Jobadabra's browser takes nothing
const SETTLE_MS = 3 * 60_000;  // "can't reach the form" is often said of the posting just before its form opens: it counts when nothing better came in this time
const REPORT_MS = 60_000;      // a filled form's report may come a few seconds after its hand-off (4 s on the owner's Mac, 18 Dec 2026): it is waited for this long
// The session's stuck reasons (lib/application-journey.js STUCK), as this flow's codes.
export const TURN = {account: 'account', email: 'by-email', told: 'told'};
export const DEAD_END = {'no-form': 'no-form', incomplete: 'nothing-filled', other: 'unclear', site_broken: 'site-broken'};
// The background run's own hand-off codes (lib/background-apply-store.js, extension/background-apply.js). Any other one is the person's turn.
export const ENDED_BY_PERSON = new Set(['stopped', 'cancelled', 'mode_changed', 'mode_changed_or_not_opted_in']);   // words-ok: our own hand-off reason ids, not page knowledge
export const FAILED = new Set(['no_form', 'no_progress', 'incomplete_or_uncertain', 'page_changed_or_incomplete', 'submission_outcome_unknown', 'attempt_already_reserved', 'browser_session_unavailable',
  'judgment_unavailable', 'page_unavailable', 'page_moved', 'submit_not_pressed', 'kit_unread']);   // words-ok: our own hand-off reason ids, not page knowledge
export const HANDED = new Set(['manual_submit_required', 'needs_user_handoff']);
export const CHECKED = 'incomplete_or_uncertain';   // words-ok: our own hand-off reason id: the form check found the form not ready for Submit
/** Our own reason id as its reported word. Pure. */
export const codeOf = reason => String(reason || '').replace(/_/g, '-');

/** The watcher of one app run. `start(flow, route)` is lib/flow-health.js startAttempt; now, setTimer, clearTimer and soon are a test's clock, `slept` the time asleep (lib/awake.js sleptMs). -> {session(event, view), form(state), about(id)} */
export function createApplyFlowWatch({start = startAttempt, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, soon = queueMicrotask, slept = sleptMs} = {}) {
  let takenAt = 0;   // when a background job last left the queue
  const items = new Map();   // session id -> {view, kind: '' | 'chrome' | 'background', attempt, settle, dead}

  const end = (item, outcome, reason = '') => {
    clearTimer(item.settle);
    item.settle = null;
    item.attempt?.end(outcome, reason);
    item.last = item.attempt || item.last;
    item.attempt = null;
    item.over = true;
  };

  function chrome(item) {
    const {view} = item;
    if (view.outcome) return end(item, view.outcome === 'submitted' ? 'ok' : 'cancelled');
    if (view.stuck === 'stopped') return view.stopSource === 'user' ? end(item, 'cancelled') : end(item, 'failed', 'extension-stopped');
    if (TURN[view.stuck]) return end(item, 'handoff', TURN[view.stuck]);
    const dead = DEAD_END[view.stuck] || '';
    if (dead === item.dead) return undefined;
    clearTimer(item.settle);
    Object.assign(item, {dead, settle: null});
    if (dead) { item.settle = setTimer(() => end(item, 'failed', dead), SETTLE_MS); item.settle?.unref?.(); }
    return undefined;
  }

  // A queued job says nothing by itself, so a browser that takes none is found by this wait; it starts over while other jobs are taken.
  function queueWait(item) {
    if (item.waiting) return;
    item.waiting = true;
    const since = now(), asleep = slept();
    setTimer(() => quietly(() => {
      item.waiting = false;
      if (item.over || item.attempt || items.get(item.view.id) !== item || item.view.background?.state !== 'queued') return;
      // A wait the computer slept through (a dark wake runs the app while macOS still says asleep) proves nothing about the browser: it waits again. Why (21 Dec 2026, Flow health
      // "Apply in the background is broken in 0.9.74 · queue: never-started ×1": the app's store call hung through the owner's sleep).
      if (takenAt >= since || slept() > asleep || item.view.background.waitsForSlot) { queueWait(item); return; }   // held back on purpose (full slots, or the AI signed out: lib/ai-hold.js)
      item.attempt = start('background', item.view.background.mode === 'auto' ? 'auto' : 'fill');
      item.attempt.step('queue');
      end(item, 'failed', 'never-started');
    }), QUEUE_MS)?.unref?.();
  }

  function background(item) {
    const {state, reason, mode} = item.view.background;
    if (!item.attempt) {
      if (state === 'queued') { queueWait(item); return undefined; }   // still waiting its turn
      if (HANDED.has(state) && !FAILED.has(reason)) return undefined;   // it left the queue without a run
      takenAt = now();
      item.attempt = start('background', mode === 'auto' ? 'auto' : 'fill');
      item.attempt.step('queue');
    }
    if (state === 'ready_for_review') { item.attempt.step('ready'); return end(item, 'ok'); }
    if (state === 'waiting_to_submit') item.attempt.step('ready');
    if (state === 'submitting') item.attempt.step('send');
    if (state === 'receipt_confirmed') { item.attempt.step('send'); return end(item, 'ok'); }
    if (state === 'cloud') return end(item, 'handoff', 'cloud');
    if (HANDED.has(state)) return handedOver(item, reason);
    return undefined;
  }

  // How a run handed to the person ends: their Stop or Cancel is cancelled, the form check's hand-back waits for its form report, our own dead ends failed, the rest is their turn.
  function handedOver(item, reason) {
    if (ENDED_BY_PERSON.has(reason)) return end(item, 'cancelled');
    if (reason === CHECKED) return handedBack(item);
    return end(item, FAILED.has(reason) ? 'failed' : 'handoff', codeOf(reason));
  }

  // Why (18 Dec 2026, Flow health "Apply in the background is broken in 0.9.63", one Windows install, "fill: incomplete-or-uncertain ×2"): the form check hands back a filled form with fields
  // only the person can answer under this code, the same as on the owner's Mac; counted as failed, two of them read as "broken". #4619's rule stands: a fill that puts nothing in fails.
  function handedBack(item) {
    if (item.filled) return end(item, 'handoff', codeOf(CHECKED));
    if (item.awaiting) return undefined;
    item.awaiting = true;
    clearTimer(item.settle);
    item.settle = setTimer(() => quietly(() => { if (!item.over) end(item, 'failed', codeOf(CHECKED)); }), REPORT_MS);
    item.settle?.unref?.();
    return undefined;
  }

  // A session's kind is known once the code that made it has finished: a background run gets its mark right after it joins the list, and a Chrome one leaves at once when no browser was found.
  function begin(item) {
    if (item.over) return;
    if (item.view.background) { item.kind = 'background'; background(item); return; }
    item.kind = 'chrome';
    item.attempt = start('apply', 'chrome');
    item.attempt.step('open');
    if (item.gone) end(item, 'failed', 'no-browser'); else chrome(item);
  }

  function session(event, view) {
    if (event !== 'update' || !view?.id) return;
    const item = items.get(view.id);
    if (view.removed) {
      items.delete(view.id);
      if (item && !item.kind) item.gone = true;
      else if (item && !item.over) end(item, item.dead ? 'failed' : 'cancelled', item.dead || '');
      return;
    }
    if (item) {
      item.view = view;
      if (item.kind && !item.over) (item.kind === 'background' ? background : chrome)(item);
      return;
    }
    if (view.kind !== 'form' || view.outcome || !(now() - Date.parse(view.startedAt) < FRESH_MS)) return;
    const made = {view, kind: '', attempt: null, settle: null, dead: '', over: false, gone: false};
    items.set(view.id, made);
    soon(() => quietly(() => begin(made)));
  }

  function form(state) {
    const item = items.get(state?.id);
    if (!item?.attempt) return;
    const fields = !state.account && state.total > 0;   // an account page's fields are not the application's
    if (item.kind === 'background') {
      if (fields) item.attempt.step('fill');
      if (fields && state.left < state.total) item.filled = true;   // the card's own rule of "something was filled"
      if (item.awaiting && item.filled) end(item, 'handoff', codeOf(CHECKED));
      return;
    }
    item.attempt.step(fields ? 'fill' : 'take');
    if (fields && state.left < state.total) end(item, 'ok');   // the card's own rule of "something was filled" (lib/session-flow.js reported)
  }

  /** The flow attempt of a session of this run, for a problem seen on its row (lib/problem-report.js): {flow, attempt, step, trail}, {} for none. */
  const about = id => { const item = items.get(id); return (item?.attempt || item?.last)?.about?.() || {}; };
  return {session: (...args) => quietly(() => session(...args)), form: state => quietly(() => form(state)), about};
}
const quietly = work => { try { work(); } catch { /* watching never breaks applying */ } };

/** This app's one watcher; without a tracker (demo, tests, reports off) every attempt is a no-op. */
export const applyFlowWatch = createApplyFlowWatch();
