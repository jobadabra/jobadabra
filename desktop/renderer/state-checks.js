// States that cannot be, on the rows of Applying: each check reads a row's facts and says which rule it breaks. It only watches: nothing in applying reads it, and it changes no row.
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"): docs/superpowers/specs/2026-12-21-catch-problems-first.md, section 2.
// Invariants:
//   - pure: rows in, broken rules out; no window, no I/O, no clock of its own;
//   - against false alarms: a rule holds on two readings at least 5 s apart (60 s for a form the app reopened and for a paused tab, whose own reports come up to 30 s late); never during a fill or a send, nor in the
//     first 60 s after the window started; a gap of 30 s between two readings is the computer asleep, so the wait starts over; each rule once per application.
// pages/state-watch.js hands it the rows and passes its findings to lib/problem-report.js. Guard: test/unit/renderer/state-checks.test.js.

/** Each check and the codes it may say: what the row asks (a step of next-step.js, in kebab case), or fields-left. lib/problem-report.js lets no other word out. */
export const CHECKS = {
  'ready-open-question': ['fields-left', 'answer', 'answer-named', 'answer-it', 'finish-form', 'still-asks', 'form-still-open', 'refused'],
  'sent-asked-no-press': ['confirm-sent', 'was-it-sent'],
  'step-without-page': ['front-tab', 'solve-check', 'sign-in', 'make-account', 'tick', 'finish-form', 'check-file', 'check-file-any', 'check-files', 'review-submit'],
};
const START_MS = 60_000, HOLD_MS = 5000, LONG_MS = 60_000, GAP_MS = 30_000;
/** How soon the rows are read again: with a suspicion, and with none (a form's own report or the jobs may change with no event of the list). Both under GAP_MS. */
export const AGAIN_MS = HOLD_MS, IDLE_MS = 15_000;
// Our own background states while the app works on the form or sends it.
const AT_WORK = new Set(['queued', 'preflight', 'filling', 'waiting_to_submit', 'submitting', 'cloud']);   // words-ok: our own states, not page knowledge
// Ready to send rows readyStep draws on purpose, whatever their form's count: a draft or a file to look at, the app's own work, a page found closed, a press with no confirmation (#5060).
const ON_PURPOSE = new Set(['ReadDraft', 'CheckFile', 'CheckFileAny', 'CheckFiles', 'ReviewSubmit', 'Sending', 'Reopening', 'OpenBrowser', 'ConfirmSent']);
const code = step => String(step || '').replace(/(?!^)[A-Z]/g, letter => `-${letter}`).toLowerCase();

/** A69: Ready to send asks for an answer (a step of next-step.js's 'answer' section), or its form's own count says one is left. */
function readyOpenQuestion({stage, step, left, closed}) {
  if (stage !== 'ready' || !step) return '';
  if (CHECKS['ready-open-question'].includes(code(step))) return code(step);
  return left > 0 && !closed && !ON_PURPOSE.has(step) ? 'fields-left' : '';
}
/** A56: asked whether it was sent, in Applying (ConfirmSent) or on its Jobs row (`jobAsks`), though no form was ever reached. One of Full automation or our servers may have been sent where this window saw no form: not judged. */
function sentAskedNoPress({step, jobAsks, total, background}) {
  const held = background || {}, reached = total > 0 || held.readyAt > 0 || held.readyToSendAt > 0;
  if (reached || held.mode === 'auto' || held.server) return '';
  return step === 'ConfirmSent' ? 'confirm-sent' : jobAsks ? 'was-it-sent' : '';
}
/** A52: a step on the form's page whose page is known to be closed; or "bring its tab to the front, so the filling goes on" after the run ended (`stuck`), open tab or not. */
function stepWithoutPage({step, closed, stuck}) {
  if (step === 'FrontTab') return closed || stuck ? 'front-tab' : '';
  return closed && CHECKS['step-without-page'].includes(code(step)) ? code(step) : '';
}
const RULES = {'ready-open-question': readyOpenQuestion, 'sent-asked-no-press': sentAskedNoPress, 'step-without-page': stepWithoutPage};

/**
 * The rules one row breaks now, before any waiting: [{check, code}]. `row`: {id, stage (pipeline-stage.js), step (a name of next-step.js), left and total (the form's own report), closed (its page or tab is known to be gone),
 * jobAsks (its Jobs row asks "Was it sent?"), sending, stuck, cancelling, background}.
 */
export function brokenRules(row) {
  if (row.sending || row.cancelling || AT_WORK.has(row.background?.state)) return [];
  return Object.entries(RULES).map(([check, rule]) => ({check, code: rule(row)})).filter(found => found.code);
}

/** The judge of one window. read(rows, now): `now` is ms since the window started. -> {found: [{key, check, code, seconds}] to report now, waiting: whether a suspicion must be read again}. */
export function createStateChecks() {
  let seen = new Map(), last = 0;   // `${id}|${check}` -> {code, since}
  const told = new Set();
  return {
    read(rows, now) {
      const before = now - last > GAP_MS ? new Map() : seen, found = [];
      last = now;
      seen = new Map();
      for (const row of rows) {
        for (const {check, code: said} of brokenRules(row)) {
          const key = `${row.id}|${check}`, since = before.get(key)?.code === said ? before.get(key).since : now;
          if (told.has(key)) continue;
          const hold = row.background?.restored || said === 'front-tab' ? LONG_MS : HOLD_MS;
          if (now < START_MS || now - since < hold) { seen.set(key, {code: said, since}); continue; }
          told.add(key);
          found.push({key: row.id, check, code: said, seconds: Math.round((now - since) / 1000)});
        }
      }
      return {found, waiting: seen.size > 0};
    },
  };
}
