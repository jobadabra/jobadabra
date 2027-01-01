// What a restart does with a background application that was cut off before any press: which run goes on, which is queued again from its kept form, which is handed to the person.
// Moved whole out of lib/background-apply-store.js (24 Dec 2026: the store stood at its 500 lines), which calls it with its own save, hand-over and reservation read; nothing here reads or writes by itself.
// Guard: test/guards/safety/always-continue.test.js.
import {canStart, STARTABLE_STAGES} from './apply-eligibility.js';
import {UNKNOWN} from './after-send.js';
import {backgroundOnly, continuesAfterRestart, noPress, olderRun, reopenedNow, keepsNeeds, refillsOnceAfterCheck} from './background-continue.js';
import {linkedinAddress} from './submit-proof.js';
import {settleUnsure, unsureRestart} from './unsure-restore.js';
import {PRE_READY} from './update-apply-recovery.js';

const BEFORE_PRESS = new Set([...PRE_READY, 'ready_for_review', 'waiting_to_submit']);
// Why (18 Dec 2026, owner: "easily restorable in the final state" and "Wait at Ready"): a kept form reopens in Background for the person's Submit.
// Only for runs an older version queued: newer ones continue in their own mode (lib/background-continue.js; 19 Dec 2026, owner).
const RESTORE_MODES = new Set(['fill', 'auto']), RESTORE_STATES = new Set(['preflight', 'filling', 'ready_for_review', 'waiting_to_submit']);
// Why (coordinator 27, 18 Dec 2026, live on a Doctolib form: "This form was closed… Fill it again" on a form kept with its answers): a form the check handed to the person before any press
// (one question left: `incomplete_or_uncertain`) is the commonest form waiting for them, so it comes back too, refilled to stop at the same question. Never a bot check, a press or a press without a confirmation.
const KEPT_HANDOFFS = new Set(['incomplete_or_uncertain']);   // words-ok: our own hand-off reason id
const keptHandoff = state => state.state === 'needs_user_handoff' && KEPT_HANDOFFS.has(state.reason) && !state.attempt && !state.submittedAt && !state.notSentAt;
const pressedByThem = state => !!state.personPressAt && !state.attempt && state.state !== 'receipt_confirmed';
const restorable = state => !!state && RESTORE_MODES.has(state.mode) && ((!state.manualOverride && RESTORE_STATES.has(state.state)) || keptHandoff(state));
// Why (19 Dec 2026, owner: "Yes, resume after updates (Recommended)"): an update may resume pre-ready work with its own batch confirmation. A fresh form proof and full wait still gate any automatic press.
const updateCanContinue = (state, stage) => !state.manualOverride && !state.readyAt && !state.reason && PRE_READY.has(state.state) &&
  !!state.chosenAt && (state.mode === 'fill' ? canStart(stage) : state.mode === 'auto' && !!state.autoConfirmedAt && STARTABLE_STAGES.includes(stage));

/** `reopenedBy` of the one refill the app makes by itself after a restart for a form held at a site's check. */
export const ONCE = 'check-refill';

/**
 * The store's restart recovery. `save(app, state)`, `manual(app, state, reason)` and `hasReservation(app)` are the store's own; `limited(app, state)`: the job may run in Background only;
 * `stopped()`: a Stop was asked; `realNow()`: the wall clock; `log`: the app's log. -> {recoverBeforePress, requeue, goOn}, each answering the saved state, or null when nothing changes.
 */

export function createRestartRecovery({save, manual, hasReservation, limited, stopped, realNow, log}) {
  async function recoverBeforePress(app, state, {updated, kept, wasStopped, resumeOnUpdate}) {
    const stoppedOnQuit = wasStopped || stopped();
    const unsure = unsureRestart(state, {now: realNow(), mayRefill: !stoppedOnQuit && kept && canStart(app.stage)});
    if (unsure) return settleUnsure(unsure, {refill: next => requeue(app, next), ask: () => manual(app, state, UNKNOWN), keep: next => save(app, next)});
    const onward = !stoppedOnQuit && afterRestart(app, state, kept);   // the way this run goes on by itself, if any
    if (onward) return onward(app, state);
    if (!stoppedOnQuit && state.manualOverride && !olderRun(state)) return null;   // refused: it stays the person's with its own reason; what follows is for older runs
    if (!stoppedOnQuit && olderRun(state) && noPress(state) && canStart(app.stage)) {
      const continueFill = updated && resumeOnUpdate && updateCanContinue(state, app.stage);
      if (continueFill || kept && restorable(state)) return await hasReservation(app)
        ? manual(app, state, 'submission_outcome_unknown') : requeue(app, state, continueFill);
    }
    // Why (7 Nov 2026, owner, QA 12, and 19 Dec 2026, coordinator 27): a closed pre-submit form needs a handoff unless it can be safely reopened above. A person's Stop remains a Stop.
    if (!keptHandoff(state) && (state.manualOverride || !BEFORE_PRESS.has(state.state))) return null;
    return manual(app, state, stoppedOnQuit ? 'stopped' : updated ? 'app_updated' : 'app_closed');   // words-ok: our own hand-off reason ids, not page knowledge
  }
  // A restored form starts over at the queue, its owner and its last judgment cleared: only a fresh judgment of the reopened page makes it ready again.
  // A run that continues by itself keeps its mode and its original stamps (`goOn` below, and the update recovery of older runs). An older version's kept form waits at Ready for the person.
  // `keepMode`: the run keeps its mode and stamps. `resumed`: its page was cut off mid-run and goes on (the extension refuses that for a form already handed to the person); otherwise it is reopened afresh from its kept form.
  const requeue = (app, state, keepMode = false, resumed = keepMode, by = '') => save(app, {...state,
    ...(state.mode === 'auto' && !keepMode ? {mode: 'fill', restoredFrom: 'auto', autoConfirmedAt: '', linkedinConfirmedAt: ''} : {}),
    state: 'queued', owner: '', launchedAt: 0, signature: '', submitControl: '', readyAt: 0, ...keepsNeeds(state),
    restoredAt: resumed ? 0 : realNow(), resumedAt: resumed ? realNow() : state.resumedAt, reopenedBy: by,
    manualOverride: false, reason: '', handoffAt: 0});
  // A form held at a site's check is filled again once after a restart (A136 as changed, 24 Dec 2026): in Background, never on LinkedIn, whose own stop rule holds. The mark stays until the person goes on themselves (the store's carryOn);
  // reopeningNeeds: it stays the person's on the list until the new page is judged (A265). -> the refill, or null when this form is not one.
  // Why (24 Dec 2026, found by the apply journey): the hidden browser still keeps this form's row as "held at a check" and refuses any start the app makes over it by itself (a `held` start, lib/kept-forms-keeper.js launch):
  // the one refill was handed back in 4 s without its page ever opening. `reopenedBy` says whose start this is, so that one start is not sent as held.
  const afterRestart = (app, state, kept) => (continuesAfterRestart(state, app.stage, {now: realNow()}) ? goOn : onceAtCheck(app, state, kept));
  const onceAtCheck = (app, state, kept) => (!linkedinAddress(app.url) && refillsOnceAfterCheck(state, app.stage, {kept}) ? refillOnce : null);
  const refillOnce = async (app, state) => { if (await hasReservation(app)) return manual(app, state, UNKNOWN); log('apply', 'a form held at a site\'s check is filled again once by itself', {session: state.session, reason: state.reason, was: state.mode}); return requeue(app, {...state, checkRefillAt: realNow(), reopeningNeeds: true}, false, false, ONCE); };
  // A run that continues by itself (lib/background-continue.js) keeps its mode and its own confirmation, unless its job may run in Background only; a reserved press is asked about instead.
  const goOn = async (app, state) => (await hasReservation(app) && !state.refusedPress ? manual(app, state, UNKNOWN) : requeue(app, {...state, reopens: reopenedNow(state, realNow())}, state.mode === 'fill' || !(limited(app, state) || backgroundOnly(state)), !(state.manualOverride || state.state === 'queued' && state.restoredAt)));   // a held form reopens afresh, also after a second restart while it still waits in the queue: found mid-question it was refused (journey, 21 Dec 2026)
  // A run with the person's own Submit on the page or in Chrome is never looked at for a refill: "did it go?".
  const unlessPressed = (app, state, how) => (pressedByThem(state) ? manual(app, state, UNKNOWN) : recoverBeforePress(app, state, how));
  return {recoverBeforePress: unlessPressed, requeue, goOn};
}
// The rules above, for the store's own checks (lib/background-apply-store.js): exported here so the moved lines stay as they were.
export {BEFORE_PRESS, RESTORE_MODES, RESTORE_STATES, keptHandoff, restorable};
