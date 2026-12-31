// Flow health of the wait for a form: "continue" (Continue or Fill it again, from the press until the hidden browser has the form) and "batch-open" (Apply to N jobs, from the press until it has the first one).
// Why (owner, 21 Dec 2026: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"; the same day his Continue took 26 s and his 5-job batch 97 s): both
// showed only in that computer's own log. What the form does after it opened is lib/apply-flow-watch.js; whether a batch started at all is lib/batch-flow.js.
// Invariants: only a fixed code and seconds leave, never a job, an answer or an error's text; a Continue that starts empty although the application had answers is a failure, never an ok; the answer is passed on as it is.
// Guard: test/unit/main/open-flow.test.js.
import {ENDED_BY_PERSON, HANDED} from './apply-flow-watch.js';
import {startAttempt} from './flow-health.js';
import {allStates} from './review.js';
import * as terminals from './terminals.js';
export {storeRoute} from './continue-report.js';

const quietly = work => { try { return work(); } catch { return undefined; } };   // reporting never breaks applying
const THEIR_TURN = new Set(['no-browser', 'no-room', 'sent-unsure', 'linkedin-paused', 'held', 'not-eligible']);   // a refusal that is right: something only the person can settle

/** Why a Continue was refused, as its reported code, from the answer the window gets. Pure. */
export function refusedCode(answer) {
  if (answer?.code === 'BACKGROUND_BROWSER_MISSING') return 'no-browser';
  if (answer?.code) return String(answer.code);
  if (answer?.busy) return 'browser-silent';
  const [row] = answer?.outcomes || [];
  return row?.fault || ({busy: 'held', 'already-queued': 'held', ineligible: 'not-eligible'})[row?.status] || 'other';
}

/** `stateOf(id)`: a session's background state now ('' when it is gone). `start(flow, route)`: lib/flow-health.js startAttempt. -> {continued, batch, session(event, view)}. */
export function createOpenFlow({stateOf = () => '', start = startAttempt} = {}) {
  const waiting = new Set();   // {ids: the sessions one press waits for, end(outcome, reason), note}
  // One session's state: still queued says nothing; its first state after the queue is the browser taking it; a run ended before that leaves the wait.
  function seen(id, state, reason = '') {
    for (const wait of waiting) {
      if (!wait.ids.has(id) || state === 'queued') continue;
      if (state && !HANDED.has(state)) { waiting.delete(wait); wait.attempt.end('ok', wait.note); continue; }
      wait.ids.delete(id);
      wait.byPerson &&= !state || ENDED_BY_PERSON.has(reason);
      if (!wait.ids.size) { waiting.delete(wait); if (wait.byPerson) wait.attempt.end('cancelled'); else wait.attempt.end('failed', 'never-opened'); }
    }
  }
  const waitFor = (attempt, ids, note = '') => {
    attempt.step('open');
    waiting.add({attempt, ids: new Set(ids), note, byPerson: true});
    for (const id of ids) seen(id, stateOf(id) || 'queued');   // the browser may have it already
  };
  /** One press of Continue: `work()` -> lib/fill-again.js's answer. `hadAnswers()`: asked before the work, which may let the old form go. `route`: the store's kind. */
  async function continued(route, hadAnswers, work, noCopy = () => false) {
    const attempt = quietly(() => start('continue', route)), had = quietly(hadAnswers) === true, bare = quietly(noCopy) === true;
    quietly(() => attempt.step('press'));
    let answer;
    try { answer = await work(); } catch (error) { quietly(() => attempt.end('failed', 'failed')); throw error; }
    // Why (31 Dec 2026, a Windows update from 0.9.63, which kept no forms): the form was filled again with nothing said, so the person could not know to type their own entries again.
    const lost = !!answer?.ok && answer.how === 'fresh' && had && bare;
    quietly(() => {
      if (!answer?.ok) { const code = refusedCode(answer); return attempt.end(THEIR_TURN.has(code) ? 'handoff' : 'failed', code); }
      if (answer.how === 'fresh' && had) return attempt.end('failed', 'answers-lost');
      // Why (21 Dec 2026, the owner's restart): a form still in line after a restart was reported as gone on at once, while it opened 42 s later and nobody was told. One already open ends here as before.
      if (answer.how === 'running' && !(answer.sessions || []).some(id => stateOf(id) === 'queued')) return attempt.end('ok', 'running');
      return waitFor(attempt, answer.sessions || [], ['fresh', 'running'].includes(answer.how) ? answer.how : 'kept');
    });
    return lost ? {...answer, answersLost: true} : answer;
  }
  /** One Apply batch in the hidden browser: `work()` -> its answer; `prepared()`: whether kits or CVs were made first, so its seconds are not compared with a batch that was ready. A batch that started nothing ends here as the person's turn: lib/batch-flow.js says why. */
  async function batch(route, work, prepared = () => false) {
    const attempt = quietly(() => start('batch-open', route));
    quietly(() => attempt.step('press'));
    let answer;
    try { answer = await work(); } catch (error) { quietly(() => attempt.end('failed', 'failed')); throw error; }
    quietly(() => {
      if (answer?.stopped) return attempt.end('cancelled');
      if (answer?.check) return attempt.end('handoff', 'form-check');
      if (!answer?.ok || !answer.sessions?.length) return attempt.end('handoff', 'none-to-start');
      return waitFor(attempt, answer.sessions, quietly(prepared) ? 'prepared' : 'ready');
    });
    return answer;
  }
  const session = (event, view) => quietly(() => { if (event === 'update' && view?.id && waiting.size) seen(view.id, view.removed ? '' : view.background?.state || 'queued', view.background?.reason); });
  return {continued, batch, session};
}

/** This app's one watcher (session events: lib/session-handlers.js watchSessions); without a tracker every attempt is a no-op. */
export const openFlow = createOpenFlow({stateOf: id => terminals.record(id)?.background?.state || ''});
/** Whether the application had answers before this press: a kept form, or a form last seen with fields filled in. */
export const hadAnswers = (item, keeper) => !!item && (keeper?.has?.(item.id, item.url) === true || allStates().some(state => state.id === item.id && state.total > 0 && state.left < state.total));
