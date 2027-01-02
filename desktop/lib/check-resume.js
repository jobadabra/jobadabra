// A form held at a site's check, once the person did it on its page in the app: the stored run goes on, and what the site answered to it is counted and reported.
// Why (owner, 21 Dec 2026, via coordinator 27): "we should do all the things (even solving a captcha) within app". Nobody knew whether a site accepts a check solved in Jobadabra's browser, so it is written down each time.
// Invariants: a run with a Submit press never goes on here; one that does waits for the person's own Submit (mode fill), since a check lowers the job to Background for good (renderer/max-automation.js).
// "Solved" is said only when the page itself showed its check as done (extension/check-passed.js). Guard: test/unit/main/check-resume.test.js.
import {startAttempt} from './flow-health.js';
import {reportProblem} from './problem-report.js';
import {reliability} from './reliability-records.js';

const isCheck = reason => /^captcha_/.test(reason || '');   // words-ok: our own hand-off reason ids, not page knowledge
/** A site that asked again this often after the person's step is said to keep asking, with Try again as the main step. Why (22 Dec 2026, via coordinator 27): the count never refuses a pass the
 * person then makes: a hand-over counted by mistake left a solved form stuck for good. */
export const CHECK_TRIES = 2;

/** Pure: the stored run going on after the person's step, or null when it may not. A page met before its form is `preflight` again, so one with no form behind it still ends as such. */
export function wentOn(state, {solved = false, now = 0} = {}) {
  if (!state?.manualOverride || !isCheck(state.reason) || state.attempt || state.submittedAt) return null;
  const check = {check: {again: state.check?.again || 0, solved: solved === true, going: true}};
  return {...state, ...check, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: '', state: state.reason === 'captcha_runtime' ? 'filling' : 'preflight',   // words-ok: our own hand-off reason id, not page knowledge
    manualOverride: false, reason: '', handoffAt: 0, resumedAt: now};
}
/** Pure: whether a held form is still filled on by itself after the person's step, for the notice's words. */
export const goesOnByItself = state => wentOn(state) !== null && (state.check?.again || 0) < CHECK_TRIES;
/** Pure: what a hand-over keeps of the check: asked again after the person's step is counted; any other hand-over, or a form that got ready, ends the story. */
export function checkAfter(state, reason) {
  if (!isCheck(reason)) return {check: undefined};
  return state.check ? {check: {again: (state.check.again || 0) + (state.check.going ? 1 : 0), solved: state.check.going === true && state.check.solved === true}} : {};
}
/** Pure: the held run after a look that found the check still there on a new page: counted, never called solved. null when it is not held at a check. */
export const stillAsked = state => (state?.manualOverride && isCheck(state.reason) && !state.attempt ? {...state, check: {again: (state.check?.again || 0) + 1, solved: false}} : null);

const BY_PERSON = new Set(['stopped', 'cancelled']), WORKING = new Set(['queued', 'preflight', 'filling']);   // words-ok: our own hand-off reason ids, not page knowledge
/** How the wait after a check ended, from the run's state: null while it is still filling, else [outcome, reason, the step reached]. Pure. */
export function checkEnd({state, reason = '', check}) {
  if (WORKING.has(state)) return null;
  if (isCheck(reason)) return check?.solved ? ['failed', 'check-again', 'solved'] : ['handoff', 'still-asked', 'solved'];
  if (BY_PERSON.has(reason)) return ['cancelled', '', 'solved'];
  if (['no_form', 'judgment_unavailable', 'page_unavailable', 'no_progress', 'ai_stopped'].includes(reason)) return ['failed', reason.replace(/_/g, '-'), 'solved'];   // words-ok: our own hand-off reason ids, not page knowledge
  return ['ok', '', 'fill'];
}
/** Pure: the person pressed Try again on a held check (also one asked twice): counted from the start. null when it is not held at a check, or a Submit was pressed. */
export const retried = state => (state?.manualOverride && isCheck(state.reason) && !state.attempt && !state.submittedAt ? {...state, check: {again: 0, solved: false}} : null);
/**
 * Try again (Continue) on a form whose check was asked twice: another look at its open page, in the same session; never an empty form in its place.
 * `parts`: the controller's {askAgain(item), browser()}. -> null when it is not such a form or its page is gone (the usual way goes on), else continueApplication's answer.
 */
export async function lookAgain(item, kept, {askAgain, browser} = {}) {
  // Only where the automatic way stopped: before that the page is looked at by itself, and Continue answers that the check is the person's (guard: test/unit/main/fill-again.test.js).
  if (!retried(kept) || (kept.check?.again || 0) < CHECK_TRIES || !askAgain) return null;
  const pages = await browser().sessionsWithPage([item.id]).catch(() => null);
  if (pages && !pages.has(item.id)) return null;
  if (!pages || !(await askAgain(item))) return {ok: false, busy: true, code: pages ? 'store-silent' : 'browser-silent'};   // a browser or a store that does not answer changes nothing
  browser().checkLook(item.id).catch(() => {});   // not awaited: the look asks the AI; what it finds arrives as the session's next state
  return {ok: true, how: 'running', sessions: [item.id], mode: 'fill', capped: ''};
}
/** A check's hand-over after that job's accepted pass: written down with who posted it, and nothing else changes. Why (22 Dec 2026, A200, via coordinator 27): CI showed a passed page held again by a post
 * no line named; a real case is needed before the hold may change. `was`: the run as last known. Codes and ids only. */
export function lateCheck(log, session, payload, was, now) {
  if (!was?.resumedAt || !isCheck(payload.reason)) return;
  log('apply', 'check: a hand-over arrived after the pass', {session, reason: String(payload.reason).slice(0, 40), post: String(payload.post || 'untagged').slice(0, 20), run: String(payload.run || '').slice(0, 20), msSincePass: now - was.resumedAt, reopened: was.restoredAt > 0});
}
/** A check's hand-over that follows a second look which said "none" (extension/check-second-look.js): one of the two was wrong, so it is written down and reported once for the job. Codes, an id and seconds only. */
export function heldAfterNone(log, session, payload, report = reportProblem) {
  if (!isCheck(payload.reason) || !Number.isFinite(payload.afterNoneMs)) return;
  log('apply', 'check: held after the second look said none', {session, reason: String(payload.reason).slice(0, 40), post: String(payload.post || 'untagged').slice(0, 20), ms: payload.afterNoneMs});
  report({key: session, signal: 'state', check: 'check-after-none', code: 'held', seconds: Math.round(payload.afterNoneMs / 1000)});
}
/** The extension's 'check-passed' | 'check-still' about a held page (extension/check-passed.js): stored, then shown and reported. {ok: false} when the run may not take it (stopped, a press, asked too often). */
export async function checkStep({action, solved, pressed, looks, acted}, {item, store, owner, checks, stopped, cache, waitingAnswers = () => []}) {
  const still = action === 'check-still';
  // Why (22 Dec 2026, live on 0.9.98): a site that loads its check page again by itself was counted as asking again, and the card stopped saying the fill goes on. Only the person's own try counts (`acted` false: nobody's).
  if (still && acted === false && !stopped) return {ok: true};
  const state = stopped ? null : await store.afterCheck(item.url, item.id, owner, {still, solved: solved === true});
  if (!state) return {ok: false};
  if (still) checks.still(item.id, state.check.again, {pressed: pressed === true, looks: Number.isInteger(looks) ? looks : 0}); else if (state.check) checks.passed(item.id, state.check.solved, acted);   // which look counted, codes only (27, A148)
  cache(item, state);
  const answers = still ? [] : waitingAnswers(item.id);   // what the person answered while the check stood (after-check-answers.js)
  return {ok: true, ...(answers.length ? {answers} : {})};
}
/** The reports of one app run (flow "check", jobadabra-web shared/flow-report.js): {passed(id, solved), still(id), seen(id, state)}. Reporting never breaks applying. */
export function createCheckFlow({start = startAttempt, route = () => 'notion', log = () => {}, mark = reliability.mark} = {}) {
  const going = new Map(), quietly = work => { try { return work(); } catch { return undefined; } };
  return {
    passed(id, solved, acted) {
      mark(id, solved ? 'realCheck' : acted === false ? 'clearedCheck' : 'unknownCheck');
      log('apply', solved ? 'check: solved by the person, the fill goes on' : 'check: no longer on the page, the fill goes on', {session: id});
      quietly(() => { const attempt = start('check', route()); attempt.step('solved'); going.set(id, attempt); });
    },
    still(id, again, {pressed = false, looks = 0} = {}) {
      mark(id, 'checkBack');
      log('apply', 'check: a new page still asks for it, solving was not seen', {session: id, again, pressed, looks});
      quietly(() => { const attempt = start('check', route()); attempt.step('solved'); attempt.end('handoff', 'still-asked'); });
    },
    seen(id, state) {
      const attempt = going.get(id), end = attempt && checkEnd(state);
      if (!end) return;
      going.delete(id);
      const [outcome, reason, step] = end;
      if (reason === 'check-again') mark(id, 'checkBack');
      log('apply', outcome === 'ok' ? 'check: accepted, the filling went on' : 'check: the filling did not go on', {session: id, why: reason, again: state.check?.again || 0});
      quietly(() => { if (step === 'fill') attempt.step('fill'); attempt.end(outcome, reason || undefined); });
    },
  };
}
