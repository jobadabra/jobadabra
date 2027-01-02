import {createHash} from 'node:crypto';
import {HANDOFF} from './background-apply-words.js';
import {AUTO_DEFAULTS} from '../renderer/apply-settings-model.js';

// The background controller's small pure parts, moved out of background-apply-controller.js (18 Dec 2026, its 500 lines were full): the mode a batch is queued under, the e2e proof of a due check, and the stall sweep's timer.

/**
 * The mode and confirmation a batch is queued under, or the refusal. With `batch` ({autoConfirmedAt, linkedinConfirmedAt}) they are the call's own; without it, the saved Apply mode and its saved confirmation.
 * Why (2026-10-29, owner: "go ahead" with the switch; 7 Nov 2026, #3363): Full automation runs only after the person confirmed it, in Settings → Apply or in this very call; the window's pick alone is not enough.
 * The choice stamp (`chosenAt`) is the batch's own when its window picked the mode (lib/apply-handlers.js 'apply', owner 3 Dec 2026), else the one saved in Settings (a job's ⋯ pick, behind the
 * first-Apply gate).
 */
export function batchSettings(saved, mode, batch) {
  const chosen = batch ? {...saved, mode, chosenAt: batch.chosenAt || saved.chosenAt, autoConfirmedAt: mode === 'auto' ? batch.autoConfirmedAt || '' : '', linkedinConfirmedAt: mode === 'auto' ? batch.linkedinConfirmedAt || '' : ''} : saved;
  if (mode === 'auto' && !chosen.autoConfirmedAt) return {error: batch ? 'Full automation is off until you confirm it: pick it again in Apply to jobs.' : 'Full automation is off until you confirm it in Settings → Apply.'};
  if (chosen.mode !== mode || !chosen.chosenAt) return {error: 'Confirm the saved Apply mode first.'};
  return {chosen};
}

/**
 * The item's own choices for one queued job: `eligibility` ({allowIneligible, readyToSendAt}) is the call's, else the batch's `chosen` as it is.
 * Why (owner, 18 Dec 2026, via coordinator 27, "Only forward"): a Ready to send form filled again (lib/fill-again.js) keeps its Ready stamp, so it stays in Ready to send.
 */
export function chosenWith(chosen, eligibility) {
  if (!eligibility) return chosen;
  return {...chosen, allowIneligible: eligibility.allowIneligible === true, ...(eligibility.readyToSendAt ? {readyToSendAt: eligibility.readyToSendAt} : {})};
}

/**
 * Runs `sweep` every `every` ms (default 30 s) and logs a failure instead of throwing; returns the function that stops it. `set` and `clear` are injectable so a test never waits for a clock.
 * Why (2026-10-29, owner): the stall sweep is the app's own timer; with the extension closed nothing else asks.
 */
export function watchStalled(sweep, {every = 30000, set = setInterval, clear = clearInterval, onError = () => {}} = {}) {
  const timer = set(() => { Promise.resolve().then(sweep).catch(onError); }, every);
  return () => clear(timer);
}
/** When a ready job's Full automation wait runs out: its ready time plus the wait of `current` (the poll's config: its auto.waitMin, else the default), or the next look at an answer being checked (answer-check.js) when that is later; 0 when it is not ready. */
export const dueAtOf = (state, current) => (state.readyAt ? Math.max(state.readyAt + (current?.auto?.waitMin ?? AUTO_DEFAULTS.waitMin) * 60000, state.answerCheck?.at || 0) : 0);
/** What holds a ready form's Send, for its card: our site has not answered (sendWaits), one answer is being checked, or could not be and is named (answer-check.js). -> only the ones that are so. `held`: why nothing is sent automatically (notion-sent-look.js). Pure. */
export const sendHolds = (state, held = '') => ({...(held && state.state === 'waiting_to_submit' && {sendHold: held}), ...(state.sendWaits ? {sendWaits: true, ...(state.sendSignedOut && {sendSignedOut: true})} : {}), ...(state.answerCheck ? {answerCheck: true} : {}), ...(state.uncheckedAnswer ? {uncheckedAnswer: state.uncheckedAnswer} : {})});
/** Only an extension request can supply the e2e proof that it looked at this due job (`at`: the controller's clock now); app clock wakes are not evidence. -> the decision, or null. */
export function decisionForPoll(state, dueAt, via, at) {
  if (process.env.JOBADABRA_E2E !== '1' || via !== 'extension' || state.mode !== 'auto' || !dueAt) return null;
  if (state.state !== 'waiting_to_submit' && !HANDOFF.has(state.state)) return null;
  const reason = HANDOFF.has(state.state) ? state.reason : at >= dueAt ? 'due' : 'waiting';
  return {via, at, dueAt, state: state.state, reason};
}
/**
 * Pure: what makes the judged form this form: the page as the judge read it, without where each field stands on the screen. A new one starts Full automation's wait again (background-apply-store.js ready).
 * Why (owner, 20 Dec 2026: "Yes, fix it (Recommended)"): the app's own check scrolls Submit into view after the first verdict, so the next one read every field elsewhere and the whole wait ran twice. Guard: test/unit/main/send-wait-same-form.test.js.
 */
export const formSignature = (sketch = {}) => createHash('sha256').update(JSON.stringify({...sketch, ...(Array.isArray(sketch?.controls) ? {controls: sketch.controls.map(control => ({...control, at: undefined}))} : {})})).digest('hex');
