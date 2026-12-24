// Lifts a job's automation limit after a new look at its form (owner, 24 Dec 2026: "yes" to "only a new look at the form lifts a captcha limit: the page's own reader finds no check to solve and the AI says there is none; a sign-in wall is never lifted").
// Why: an invisible check's corner badge was taken for a check, and "for good" kept such a job out of Full automation for ever (9 of 36 ready strong matches were limited, 24 Dec 2026).
// Invariants: only a limit every one of whose records says "captcha" goes; a sign-in wall, or a cause nobody kept, stays. Never while an application of the job is open. A write that fails leaves the job limited:
// the check is written first, and until the hand-off is written too its own limit still holds. Nothing here lets a job be sent: the Submit gate reads the page itself. Guard: test/guards/safety/lift-limit.test.js.
import {BACKGROUND, CAPTCHA, maxWhy, storedMax, withoutMax} from '../renderer/max-automation.js';   // words-ok: our own id of what set the limit

/** What the job's records say together about the cause of its limit: '' when one of them does not know it. `inHand`: this run's own memory (undefined: none). Pure. */
export function limitWhy(app, state, inHand) {
  const told = [...(inHand === undefined ? [] : [inHand]), ...(state?.maxAutomation === BACKGROUND ? [state.maxWhy || ''] : []), ...(storedMax(app.apply_readiness) === BACKGROUND ? [maxWhy(app.apply_readiness)] : [])];
  return told.length && told.every(why => why === told[0]) ? told[0] : '';
}

/** The store's `lift(url)` -> whether the limit went. `lowered`: the store's own memory of limits (Application id -> cause); `endedRun(app, state)`: the job's last run is over. */
export const createLift = ({serial, load, save, ask, lowered, endedRun, log}) => url => serial(url, async app => {
  const state = await load(app), held = lowered.get(app.id);
  if (limitWhy(app, state, held) !== CAPTCHA || (state && !await endedRun(app, state))) return false;   // words-ok: our own id of what set the limit
  const free = {...app, apply_readiness: withoutMax(app.apply_readiness)};
  await ask('applications', 'update', {app_id: app.id, fields: {apply_readiness: free.apply_readiness}});
  lowered.delete(app.id);
  if (state?.maxAutomation) {
    const {maxAutomation: _max, maxWhy: _why, ...rest} = state;
    await save(free, rest);
  }
  log('apply', 'a new look found no check on the form: the job may run in Full automation again', {app: app.id});
  return true;
});
