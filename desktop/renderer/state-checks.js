// States that cannot be, on the rows of Applying: each check reads a row's facts and says which rule it breaks. It only watches: nothing in applying reads it, and it changes no row.
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"): docs/superpowers/specs/2026-12-21-catch-problems-first.md, section 2.
// Invariants:
//   - pure: rows in, broken rules out; no window, no I/O, no clock of its own;
//   - against false alarms: a rule holds on two readings at least 5 s apart (60 s for a form the app reopened and for a paused tab, whose own reports come up to 30 s late); never during a fill or a send, nor in the
//     first 60 s after the window started; a gap of 30 s between two readings is the computer asleep, so the wait starts over; each rule once per application.
// pages/state-watch.js hands it the rows and passes its findings to lib/problem-report.js. Guard: test/unit/renderer/state-checks.test.js.

/** Each check and the codes it may say: what the row asks (a step of next-step.js, in kebab case), or fields-left. lib/problem-report.js lets no other word out. */
export const CHECKS = {
  'ready-open-question': ['fields-left', 'answer', 'answer-named', 'answer-it', 'finish-form', 'still-asks', 'form-still-open', 'refused', 'page-disagrees'],   // page-disagrees: the open page shows a field left while the form's own report says none (lib/page-left.js, A259)
  'sent-asked-no-press': ['confirm-sent', 'was-it-sent'],
  'step-without-page': ['front-tab', 'solve-check', 'sign-in', 'make-account', 'tick', 'finish-form', 'check-file', 'check-file-any', 'check-files', 'review-submit'],
  'two-states': ['step-differs', 'applied-not-sent'],
  'counter-rows': ['number-above', 'number-below', 'repaired'],   // repaired: the window drew its lists again and the number and the rows then agreed (section 4: a tab is counted again from its rows)
  'cancelled-returns': ['back-in-needs'],
  'filling-nobody': ['no-work'],
  // The ones that are judged elsewhere: lib/state-checks.js (main process: a Send the page refused, a form with answers that nothing kept) and the press that refused a question (pages/state-watch.js answerRefused).
  'send-refused': ['form-open', 'refused', 'spam'],
  // Three presses in a row in one live view never reached the page (lib/press-log.js; A226: 25 of 25 refused and nobody was told).
  'live-clicks-dropped': ['page-scrolled', 'page-changed', 'page-unread', 'picture-unsettled', 'picture-moved', 'no-view'],
  // The review of a filled form could not read a required answer (lib/review-answers.js): the code is the field's shape.
  'review-unread': ['menu-input', 'menu-button', 'menu-box', 'file'],
  'kept-missing': ['unread', 'not-saved'],
  'account-refused': ['invalid', 'not-kept', 'file-route', 'too-large'],   // lib/account-sync-handlers.js: the server refused a change for a shape or size of our own making
  'check-after-none': ['held'],   // a form handed over for a site's check soon after the second look said the page has none (lib/check-resume.js heldAfterNone)
  'answer-not-asked': ['refused-press'],
  'list-old': ['no-answer'],   // pages/jobs-reread.js (A342): the job list on screen stayed older than a fresh read over 5 minutes while the computer was online (site: jobadabra-web #862)
  'own-browser-move': ['not-opened', 'refused-move', 'less', 'refused'],   // lib/own-browser-wiring.js: a job at a check that did not move to Jobadabra's own browser, or was refused there too (3/4)
  'sent-unknown-long': ['gmail-off', 'gmail-old', 'gmail-never', 'earlier-end', 'not-settled'],   // lib/unknown-settle.js (main process): "Was it sent?" has stood for a day and the app cannot settle it, and why (A159)
};
const START_MS = 60_000, HOLD_MS = 5000, LONG_MS = 60_000, GAP_MS = 30_000, IDLE_HOLD_MS = 180_000;   // IDLE_HOLD_MS: a row in Filling that nothing works on (the computer asleep does not count: a gap restarts the wait)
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
/** A55: Jobs and Applying name different steps for one application, or its job is "applied" while its application is not sent. `starting`: its Apply press is still being queued, so the two may differ for a moment. */
function twoStates({workStage, jobsStep, applyingStep, jobStatus, jobStage, starting}) {
  if (!workStage || starting) return '';
  if (jobsStep && applyingStep && jobsStep !== applyingStep) return 'step-differs';
  return jobStatus === 'applied' && jobStage !== 'Applying' && workStage !== 'sent' ? 'applied-not-sent' : '';
}
/** A66: a tab's number (`tabNumber`) differs from the rows drawn under it (`tabRows`), both read from one draw. A row with no number to compare is not judged. */
function counterRows({tabNumber, tabRows}) {
  if (!Number.isInteger(tabNumber) || !Number.isInteger(tabRows) || tabNumber === tabRows) return '';
  return tabNumber > tabRows ? 'number-above' : 'number-below';
}
/** A66: the job of an application the person cancelled is listed in Needs you again though nothing was pressed since (`returned`, read by pages/state-watch.js). */
const cancelledReturns = ({returned}) => (returned ? 'back-in-needs' : '');
/** A row in Filling that no one works on: the app's own work is none of queued, filling, sending, and the session itself is not live. A queued job that never starts has its own rule elsewhere. */
function fillingNobody({stage, live, background}) {
  if (stage !== 'filling' || live !== false) return '';
  return background?.state === 'queued' ? '' : 'no-work';
}
// Which rows a check really judges: a row it judged and found nothing wrong on is one "look" (the proof that a fix holds: the check looked and stayed quiet). Each line repeats its rule's own "not judged" cases above,
// so a row the rule skips is never counted as fine (Claude on #5172). A cancelled job that came back is only ever seen broken, so it has no look.
const onItsPage = step => step === 'FrontTab' || CHECKS['step-without-page'].includes(code(step));
const JUDGES = {
  'ready-open-question': row => row.stage === 'ready' && !!row.step,
  'sent-asked-no-press': row => (row.step === 'ConfirmSent' || !!row.jobAsks) && row.background?.mode !== 'auto' && !row.background?.server,
  'step-without-page': row => !!row.step && onItsPage(row.step),
  'two-states': row => !!row.workStage && !row.starting,
  'counter-rows': row => Number.isInteger(row.tabNumber) && Number.isInteger(row.tabRows),
  'filling-nobody': row => row.stage === 'filling' && row.background?.state !== 'queued',
};
const RULES = {'ready-open-question': readyOpenQuestion, 'sent-asked-no-press': sentAskedNoPress, 'step-without-page': stepWithoutPage, 'two-states': twoStates, 'counter-rows': counterRows, 'cancelled-returns': cancelledReturns, 'filling-nobody': fillingNobody};

/**
 * The rules one row breaks now, before any waiting: [{check, code}]. `row`: {id, stage (pipeline-stage.js), step (a name of next-step.js), left and total (the form's own report), closed (its page or tab is known to be gone),
 * jobAsks (its Jobs row asks "Was it sent?"), sending, stuck, cancelling, background}.
 */
export function brokenRules(row) {
  if (row.sending || row.cancelling || AT_WORK.has(row.background?.state)) return [];
  return Object.entries(RULES).map(([check, rule]) => ({check, code: rule(row)})).filter(found => found.code);
}

/** Counts into `looks` each check that judged a row and found nothing wrong, a row once per check (`looked`); a row the app is working on is not judged. */
function addLooks(rows, looked, looks) {
  for (const row of rows) {
    if (row.sending || row.cancelling || AT_WORK.has(row.background?.state)) continue;
    const broken = brokenRules(row), quiet = Object.keys(JUDGES).filter(check => JUDGES[check](row) && !broken.some(found => found.check === check) && !looked.has(`${row.id}|${check}`));
    for (const check of quiet) { looked.add(`${row.id}|${check}`); looks[check] = (looks[check] || 0) + 1; }
  }
}

/** The judge of one window. read(rows, now): `now` is ms since the window started. -> {found: [{key, check, code, seconds}] to report now, waiting: whether a suspicion must be read again}. takeLooks(): {check: rows it judged and found nothing wrong on} since the last take, a row once per check. */
export function createStateChecks() {
  let seen = new Map(), last = 0;   // `${id}|${check}` -> {code, since}
  const told = new Set(), looked = new Set(), looks = {};
  return {
    takeLooks() { const taken = {...looks}; for (const check of Object.keys(looks)) delete looks[check]; return taken; },
    read(rows, now) {
      const before = now - last > GAP_MS ? new Map() : seen, found = [];
      last = now;
      seen = new Map();
      addLooks(rows, looked, looks);
      for (const row of rows) {
        for (const {check, code: said} of brokenRules(row)) {
          const key = `${row.id}|${check}`, since = before.get(key)?.code === said ? before.get(key).since : now;
          if (told.has(key)) continue;
          const hold = check === 'filling-nobody' ? IDLE_HOLD_MS : row.background?.restored || said === 'front-tab' ? LONG_MS : HOLD_MS;
          if (now < START_MS || now - since < hold) { seen.set(key, {code: said, since}); continue; }
          told.add(key);
          found.push({key: row.id, check, code: said, seconds: Math.round((now - since) / 1000)});
        }
      }
      return {found, waiting: seen.size > 0};
    },
  };
}
