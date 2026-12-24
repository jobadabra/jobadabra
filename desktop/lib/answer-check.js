// Full automation's Send while one answer is being checked against a saved line that reads differently now and the AI has not said yet whether it means something else: the form stays Ready and is looked at again by itself.
// Why (24 Dec 2026, Claude's review of #5384, coordinator 27): with the AI busy the gate handed the form to the person at once, though nothing in it was known to be wrong.
// Invariants: it only ever refuses: nothing is sent while the check is open, and the look after it passes the whole gate again. Used by background-apply-store.js reserve. Guard: test/guards/safety/changed-fact-not-sent.test.js.
/** The keeper's word (kept-forms-keeper.js oldFact) for a form with such an answer. */
export const FACT_UNSURE = 'fact_unsure';   // words-ok: our own reason id
const AGAIN_MS = 30_000, MOST_MS = 10 * 60_000, STALE_MS = 5 * 60_000;

/**
 * Pure: the state's next `answerCheck` {since, at} (`at`: when to look again), or null when it has been open for 10 minutes: then the form waits for the person's own Send.
 * One left from an earlier run of the app (not looked at for 5 minutes) starts anew.
 */
export function nextCheck(old, now) {
  const since = old && now - old.at < STALE_MS ? old.since : now;
  return now - since >= MOST_MS ? null : {since, at: now + AGAIN_MS};
}

/**
 * The gate's turn on what the page is not proven to hold (`proof.filesLeft`, `proof.notTheirs`; `proof.uncheckedAnswer`: the question whose answer is being checked). `save(next)`, `deny(reason)` and `stop()` are the gate's own.
 * -> {state, refused}: `refused` is the gate's answer, undefined when nothing here holds the Send; `state` as saved. A failed save rejects, and nothing is sent.
 */
export async function checkTurn({state, proof, now, save, deny, stop}) {
  if (proof.filesLeft?.length) return {state, refused: await stop()};
  if (proof.notTheirs !== FACT_UNSURE) return {state: state.answerCheck ? await save({...state, answerCheck: null}) : state, refused: proof.notTheirs ? await stop() : undefined};
  const check = nextCheck(state.answerCheck, now);
  if (check) return {state: await save({...state, answerCheck: check}), refused: {...deny('waiting'), dueAt: check.at}};
  // Nobody could check it: the filled form waits at Ready for the person's own Send and names the answer to read, never an automatic one (as background-person-press.js noPermit). A hand-over would leave no Send to press.
  const next = await save({...state, answerCheck: null, uncheckedAnswer: String(proof.uncheckedAnswer || '').slice(0, 160), mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: '', state: 'ready_for_review', readyToSendAt: state.readyToSendAt || now});
  return {state: next, refused: {submit: false, reason: 'kept_at_background', state: next.state}};
}
