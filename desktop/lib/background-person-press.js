// The person's own Send in the app, and Full automation's Send when our site gives no permit: the two places that ask the lock (lib/send-owner.js) inside the job's own chain. Used by background-apply-store.js.
// personPress was moved out of it as it was, 23 Dec 2026 (files stay under 500 lines). Guards: test/unit/main/background-apply-person-press.test.js, test/guards/safety/one-send-asks-first.test.js.
import {UNKNOWN} from './after-send.js';
import {attemptOf} from './send-owner.js';
import {linkedinAddress} from './submit-proof.js';

const ASK_AGAIN_MS = 30_000;
/** The site answered this computer again, if only to refuse: nothing left on the run says to sign in. */
const signedInAgain = state => (state.sendSignedOut ? {...state, sendWaits: false, sendSignedOut: false} : state);

/** Everything is the store's own (background-apply-store.js): its chain, reads and writes; `sendOwner`: lib/send-owner.js. -> {personPress, autoPermit}; a failed store write rejects, and nothing is pressed. */
export function createSendSteps({serial, front, load, save, manual, reserveFor, reserveBehind, openPress, watch, sendOwner, now, realNow, uuid}) {
  /**
   * The person's own Send in the app (live view, lib/live-view-handlers.js liveSubmit) on this session's Background form at Ready: held as a press like Full automation's (reserve),
   * so an unconfirmed outcome is "check whether it went through" (the extension's submission_outcome_unknown, a quit), never a form to refill or send again.
   * Why (19 Dec 2026, ae's journey, A13 via coordinator 27): the press was never recorded; the judge's read of the unchanged form handed it over as incomplete, swallowing the
   * unknown outcome, and after a relaunch the form came back Ready to send again.
   * `press()` presses the page's button; a press that did not happen leaves the form at Ready with no attempt used. -> press()'s own answer, or {ok: false, why: 'not_ready' | 'silent' | 'signed_out' | 'server' | 'sending'}.
   */
  async function personPress(url, session, press) {
    front(url);
    const pressedSince = watch(url);
    return serial(url, async app => {
      const state = await load(app);   // the Submit gate: the state from the store, never from memory (only the record's id, which never changes, comes from memory)
      if (state?.session !== session || state.state !== 'ready_for_review' || state.manualOverride) return {ok: false, why: 'not_ready'};
      // Their own press on the page or in Chrome may have arrived: asked, never pressed beside it (as the automatic press, background-apply-store.js reserve).
      if (await openPress(app)) { await manual(app, state, UNKNOWN); return {ok: false, why: 'not_ready'}; }
      const permit = await sendOwner.ask(url, attemptOf(state), {person: true}), siteAttempt = permit.attempt;
      if (!permit.ok) {
        if (['silent', 'signed_out'].includes(permit.why)) await save(app, {...state, sendWaits: true, sendSignedOut: permit.why === 'signed_out'});   // nothing was sent, and nothing goes later by itself: they press again
        else if (state.sendSignedOut) await save(app, signedInAgain(state));
        if (['silent', 'signed_out', 'server', 'sending'].includes(permit.why)) return {ok: false, why: permit.why};
        await manual(app, state, UNKNOWN);   // it may have gone out already: "Was it sent?", and their No opens the next Send
        return {ok: false, why: 'not_ready'};
      }
      const attempt = uuid(), reserve = () => reserveFor(app, session, attempt, 'Your Send');
      await save(app, {...state, state: 'submitting', attempt, siteAttempt, submittedAt: now(), humanPressAt: realNow(), ...(press.shown ? {pressShown: true} : {})});
      // Their own click while our site was asked: never a second press beside it.
      if (pressedSince()) { sendOwner.tell(url, siteAttempt, 'not_taken'); await manual(app, state, UNKNOWN); return {ok: false, why: 'not_ready'}; }
      let pressed;
      try { pressed = await press(); } catch (error) { await reserve(); throw error; }   // it may have clicked: held as pressed
      // Clicked: the saved "submitting" state already refuses a second Send, so the reservation is written beside the chain and the site's confirmation is Sent at once (reserveBehind).
      // A LinkedIn Send keeps it before the answer: its daily limit and its gap read the presses (CLAUDE.md "LinkedIn Easy Apply"; coordinator 27, 24 Dec 2026).
      if (pressed?.ok) { if (linkedinAddress(url)) await reserve(); else void reserveBehind(app, session, attempt, 'Your Send'); return pressed; }
      sendOwner.tell(url, siteAttempt, 'not_taken');
      await save(app, {...state, sendWaits: false});   // not pressed: back at Ready, no attempt used
      return pressed || {ok: false};
    }, false, true);
  }
  /** Full automation without a permit. -> what the extension hears: it looks again by itself while the Send waits. */
  async function noPermit(app, state, why) {
    if (['silent', 'signed_out', 'sending'].includes(why)) {
      const out = why === 'signed_out', next = state.sendWaits && !!state.sendSignedOut === out ? state : await save(app, {...state, sendWaits: true, sendSignedOut: out});
      return {submit: false, reason: 'waiting', state: next.state, dueAt: now() + ASK_AGAIN_MS};
    }
    // Our server has it, or only the person may send it: the filled form waits at Ready for their own Send, never a second automatic one.
    const next = why === 'sent' ? await manual(app, state, UNKNOWN) : await save(app, {...signedInAgain(state), mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: '', state: 'ready_for_review', readyToSendAt: state.readyToSendAt || now()});
    return {submit: false, reason: why === 'sent' ? UNKNOWN : 'kept_at_background', state: next.state};
  }
  /** The site's permit for Full automation's Send, last before the press. `stop(reason)`: the store's hand-over. -> {siteAttempt} ('' when nobody had to be asked), or {refused}: what the extension hears, and nothing is pressed. */
  async function autoPermit(app, state, {url, stopped, stop}) {
    if (stopped()) return {refused: await stop('stopped')};
    const permit = await sendOwner.ask(url, attemptOf(state));
    if (!permit.ok) return {refused: await noPermit(app, state, permit.why)};
    if (!stopped()) return {siteAttempt: permit.attempt};
    sendOwner.tell(url, permit.attempt, 'not_taken');   // Stop pressed while the site was asked: that attempt is free again
    return {refused: await stop('stopped')};
  }
  return {personPress, autoPermit};
}
