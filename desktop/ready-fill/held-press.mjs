// The person's own Submit on a form our server holds open for them (Always on; private spec jobadabra-lab docs/superpowers/specs/2026-12-21-always-on-held-forms.md, 2a). Loaded by night.mjs for a held run only.
// Owner, 21 Dec 2026: "Build it.. It should be part of initial free trial, but after that only part of the Pro version".
// Design: nothing here presses, and no button is recognised. The page's own send is what counts: no-submit.mjs holds a submit-shaped request back and asks `allow`, which says yes only when the person has just
//   pressed in this page's live view and the site has given this job its ONE attempt (the same lock as Full automation's: one per install and job, whichever way it is sent); submit-gate.js decides both. idle -> held | refused.
//   The attempt belongs to this open page: a form that sends itself step by step goes on under it. An attempt already taken elsewhere is final; after any other refusal the person's next press asks again.
// Invariants: no saved mode, no timer and no AI word opens this; never LinkedIn; never after the page answered 401, 403 or 429. The log and what the app hears are fixed words, never an answer or an address.
// Guard: desktop/test/guards/safety/held-press.test.js.
import {BLOCKED_STATUS, gatePersonPress, personRefusal} from './submit-gate.js';

export const SEND_MS = 30000;      // how long the container's floor stays open for that one write (auto-commands.mjs PRESS_WINDOW_MS, the same)

/** Pure: is this live view message the person pressing something: the left button going down, or Enter or Space? Typing, moving and scrolling are not. */
export const isPress = message => (message?.t === 'mouse' && message.type === 'mousePressed' && message.button === 'left') || (message?.t === 'key' && !message.up && ['Enter', ' '].includes(message.key));

/**
 * `reserve(jobId)` -> {ok, attempt} | {ok: false, error} (the site's /reserve); `egress` the container's floor ({allowOnce(address, ms)}); `tell(jobId, word)`: `reserved` or the gate's reason (submit-gate.js).
 * -> {hold(jobId, page), pressed(page), view(page), allow(request) -> Promise<boolean> (no-submit.mjs), answered(response), stateOf(jobId) -> {state, attempt}}.
 */
export function createHeldPress({reserve, egress = null, tell = () => {}, now = Date.now}) {
  const forms = new Map();   // page -> {job, state, attempt, status, pressedAt, asking}
  const formOf = request => { try { return forms.get(request.frame().page()) || null; } catch { return null; } };   // a service worker's request has no frame: never the person's press
  const move = (form, state, word) => { form.state = state; tell(form.job, word); };
  const pressed = page => { const form = forms.get(page); if (form) form.pressedAt = now(); };
  const asked = (form, request) => ({job: form.job, from: request.frame().url(), to: request.url(), pressedAt: form.pressedAt, status: form.status, now: now()});
  async function take(form, input) {
    const permit = await gatePersonPress(input, {reserve});
    if (form.status) return;   // the page refused us meanwhile
    form.attempt = permit.attempt || '';
    if (permit.submit) move(form, 'held', 'reserved'); else move(form, permit.final ? 'refused' : 'idle', permit.reason);
  }
  return {
    /** From now on this page is `jobId`'s held form; a form filled again gets its new page. */
    hold(jobId, page) { for (const [each, form] of forms) if (form.job === jobId) forms.delete(each); forms.set(page, {job: jobId, page, state: 'idle', attempt: '', status: 0, pressedAt: -Infinity, asking: null}); },
    pressed,
    /** What this page's live view needs (live.mjs attach options): the person's own presses in it, and nothing else, count. */
    view: page => ({onHand: message => { if (isPress(message)) pressed(page); }}),
    async allow(request) {
      const form = formOf(request);
      if (!form || form.state === 'refused') return false;
      const input = asked(form, request), reason = personRefusal(input);
      if (reason) { if (reason !== 'not_pressed') tell(form.job, reason); return false; }
      if (form.state !== 'held') await (form.asking ||= take(form, input).finally(() => { form.asking = null; }));   // two requests of one press share one reservation
      if (form.state !== 'held' || form.status) return false;
      egress?.allowOnce(input.from, SEND_MS);
      return true;
    },
    /** A navigation of the held page itself that answered 401, 403 or 429 ends its sends for good (CLAUDE.md "Safety": never tried again). */
    answered(response) {
      const request = response.request(), form = formOf(request);
      if (form && request.isNavigationRequest() && !request.frame().parentFrame() && BLOCKED_STATUS.includes(response.status()) && !form.status) { form.status = response.status(); tell(form.job, 'blocked_status'); }
    },
    stateOf(jobId) { const form = [...forms.values()].find(each => each.job === jobId); return form ? {state: form.status ? 'blocked' : form.state, attempt: form.attempt} : null; },
  };
}
