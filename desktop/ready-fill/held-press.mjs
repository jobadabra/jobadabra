// The person's own Submit on a form our server holds open for them (Always on; private spec jobadabra-lab docs/superpowers/specs/2026-12-21-always-on-held-forms.md, 2a). Loaded by night.mjs for a held run only.
// Owner, 21 Dec 2026: "Build it.. It should be part of initial free trial, but after that only part of the Pro version".
// The person's Send in the app's drawer (part 4; owner, 23 Dec 2026: "Send in our drawer"): send() clicks the button the AI named (held-send.mjs), and what the page then sends passes the same gate.
// Design: nothing here presses by itself, and no Submit is recognised by words. The page's own send is what counts: no-submit.mjs holds a submit-shaped request back and asks `allow`. Yes needs the person's press, a moment ago, on a button of this very
//   document in its live view, and the job's ONE attempt from the site (the same lock as Full automation's); submit-gate.js decides. idle -> asking -> sent | idle | refused. One press lets one request go, and after it the form sends
//   nothing more (Codex, early review 21 Dec 2026: a second click, a retry or another posting in the tab went out under the first permission), unless the employer's page said the form was not accepted (NOT_TAKEN).
//   `attempt` is made here, so asking again after an answer that never came finds the same one at the site instead of a locked job.
// Invariants: no saved mode, no timer and no AI word opens this; never LinkedIn; never after the page answered 401, 403 or 429. The log and what the app hears are fixed words, never an answer or an address.
// Guard: desktop/test/guards/safety/held-press.test.js; in a real browser desktop/integration/extension/held-form-press.test.mjs.
import {PRESS_WINDOW_MS} from './auto-commands.mjs';
import {handoff as handoffOf, isPress} from './live.mjs';
import {createSaver} from './held-save.mjs';
import {BLOCKED_STATUS, gatePersonPress, personRefusal} from './submit-gate.js';

export const FIND_MS = 90000;    // hang guard for finding the Submit button: one AI ask, 36-42 s seen on the server
export const HEARD_MS = 8000;    // after our click: how long the page may take to start its send
export const ASK_MS = 8000;        // how long the site may take to reserve: the page waits meanwhile, inside the gate's PRESSED_MS
export const CHECK_REST_MS = 4000;   // a site's check is looked at again this long after the person's last touch
export const NOT_TAKEN = [400, 422];   // the employer's site read the form and did not accept it: the person may correct it and press again

// In the page: what is under the point, or has the keys, through open shadow roots.
const ELEMENT = point => {
  const at = root => (point ? root.elementFromPoint(point.x, point.y) : root.activeElement);
  let element = at(globalThis.document);
  for (let inner = element?.shadowRoot && at(element.shadowRoot); inner && inner !== element; inner = element.shadowRoot && at(element.shadowRoot)) element = inner;
  return element;
};
const WHAT = element => {
  if (element.tagName === 'IFRAME') { const box = element.getBoundingClientRect(); return {frame: true, x: box.left + element.clientLeft, y: box.top + element.clientTop}; }
  const button = element.closest('button,input[type=submit],input[type=image],input[type=button],[role=button],a');
  return {button: !!button && !button.disabled};
};
export const openedAt = frame => frame.evaluate(() => performance.timeOrigin);   // when this frame's document was made: one that loaded again, or went elsewhere, has another
const hostOf = url => { try { return new URL(url).host; } catch { return ''; } };
const LOOK_MS = 2000;   // a frame that does not say so is not one the person may send from
/** The button the person is about to press: {button, frame} (the frame it is in, at any depth). */
export async function pressedOn(page, message) {
  let frame = page.mainFrame(), point = message.t === 'mouse' ? {x: Number(message.x) || 0, y: Number(message.y) || 0} : null;
  for (;;) {
    const element = (await frame.evaluateHandle(ELEMENT, point)).asElement();
    if (!element) return {button: false, frame};
    const what = await element.evaluate(WHAT), inner = what.frame && await element.contentFrame();
    if (!inner) return {button: !!what.button, frame};
    if (point) point = {x: point.x - what.x, y: point.y - what.y};
    frame = inner;
  }
}
/** Pure: where the form stands once the employer's site answered the send. A 5xx may have kept it or not: `no_answer`, and never sent again. */
export const outcomeOf = status => (NOT_TAKEN.includes(status) ? ['idle', 'not_taken'] : BLOCKED_STATUS.includes(status) ? ['refused', 'blocked_status'] : ['sent', status < 400 ? 'answered' : 'no_answer']);
async function within(work, ms) {
  let timer;
  try { return await Promise.race([work, new Promise(done => { timer = setTimeout(() => done(null), ms); })]); } finally { clearTimeout(timer); }
}

/**
 * `reserve(jobId, attempt)` -> {ok, attempt} | {ok: false, error} (the site's /reserve); `egress` the container's floor ({allowOnce(address, ms)}); `tell(jobId, {state, reason})`: each step, for the log; `report(jobId, {state, reason})`: the same, to the site.
 * -> {hold(jobId, page), view(page): the live view's options (live.mjs), allow(request) -> Promise<boolean> (no-submit.mjs), answered(response), failed(request), stateOf(jobId) -> {state, reason}}.
 * States: idle · asking · sent (reason: '' until the employer's page answered, then `answered` or `no_answer`, and what the page then showed: `moved_on`, or `form_open`, the form without naming what is wrong) · refused (final: the job's attempt was used elsewhere, or the page refused us).
 */
export function createHeldPress({reserve, report = () => {}, egress = null, tell = () => {}, log = () => {}, now = Date.now, look = pressedOn, opened = openedAt, askMs = ASK_MS,
  find = async () => null, confirm = async () => ({confirmed: false, check: false}), findMs = FIND_MS, heardMs = HEARD_MS, restMs = CHECK_REST_MS}) {
  const forms = new Map();   // page -> the form
  const formOf = request => { try { return forms.get(request.frame().page()) || null; } catch { return null; } };   // a service worker's request has no frame: never the person's press
  // The site hears each step (the app reads it there with the live view closed), in order and beside the press: a report never holds or fails one.
  const reported = (form, step) => { form.reporting = form.reporting.then(() => within(Promise.resolve(report(form.job, step)), askMs)).catch(() => {}); };
  const say = (form, state, reason = '', confirmed = false) => {
    Object.assign(form, {state, reason, confirmed, turn: form.turn + 1, at: new Date(now()).toISOString()});
    tell(form.job, {state, reason}); reported(form, {state, reason, ...(confirmed ? {confirmed} : {})});
    for (const viewer of form.viewers) viewer({state, reason, confirmed, at: form.at});
  };
  const checked = (form, check) => { if (form.check === check) return; form.check = check; reported(form, {check}); for (const viewer of form.viewers) viewer({check}); };
  /**
   * After a press: what does the page show? A clear yes is "sent"; the owner's rules for the rest (21 Dec 2026): moved on = sent, not confirmed; the form still there = the person's turn.
   * Only a page that names what it still needs did not take the application, so the person may press again. A form alone proves nothing: one emptied after a real send looks the same (A34), so it never opens a second send.
   * `went`: something left the browser; `only`: look at the check, and hear a clear yes. A read that ends after a newer step says nothing. -> whether this settled the press.
   */
  async function readAfter(form, frame, {was = 0, went = true, only = false} = {}) {
    const turn = form.turn;
    const {confirmed = false, check = false, known = true, after = '', missing = []} = await within(Promise.resolve().then(() => confirm(form.page, frame, was)).catch(() => null), findMs) || {known: false};
    if (form.turn !== turn) return false;
    if (known) checked(form, check);
    if (confirmed) { say(form, 'sent', 'answered', true); return true; }
    if (check || only || !went && after !== 'moved') return false;
    if (after === 'form' && missing.length) { form.again = !frame || frame.isDetached?.() ? form.page.mainFrame() : frame; say(form, 'idle', 'not_taken'); return true; }
    if (after !== 'moved' && after !== 'form') return false;
    say(form, 'sent', after === 'moved' ? 'moved_on' : 'form_open');
    return true;
  }
  // The site took the request: the app hears `answered` only once the page was read, so nobody is asked "was it sent?" while we look.
  async function arrived(form, request, status) {
    const turn = form.turn, settled = await readAfter(form, form.sentFrame, {was: request.isNavigationRequest() ? form.documents.get(form.sentFrame) || 0 : 0});
    if (!settled && form.turn === turn) say(form, ...outcomeOf(status));
  }
  // The person solved the site's check: seen a moment after their last touch, so the drawer goes on.
  function lookAgain(form) {
    if (!form.check) return;
    clearTimeout(form.resting);
    form.resting = setTimeout(() => { if (!form.own && forms.get(form.page) === form) readAfter(form, form.sentFrame, {only: form.state !== 'sent'}).catch(() => {}); }, restMs);
    form.resting.unref?.();
  }
  const sameFrame = (press, request) => { const frame = request.frame(); return frame === press.frame || frame === press.frame.parentFrame(); };   // the second: a form in a frame that sends in the page around it

  async function press(form, message) {
    if (form.own) return;   // our own Send is on its way: a press beside it changes nothing
    form.press = null;   // whatever was pressed before no longer counts
    if (form.state !== 'idle') return;
    const at = now(), mine = form.looking = {};
    const found = await look(form.page, message).catch(() => null);
    const same = found?.button && await sameDocuments(form, found.frame);
    if (found && form.looking === mine) form.press = {at, frame: found.frame, reason: !found.button ? 'not_a_button' : same ? '' : 'other_page'};
  }
  const documentsOf = async frames => new Map(await Promise.all(frames.map(async frame => [frame, await within(Promise.resolve(opened(frame)).catch(() => null), LOOK_MS)])));
  // Is the page, and the frame pressed in, still what was held? Why (Codex on #5137): a form in a frame can go to another posting while the page around it stays. The page an employer answered "not accepted" with (`again`) takes its place, once.
  async function sameDocuments(form, frame) {
    const main = form.page.mainFrame(), at = await documentsOf([main, frame]);
    if (form.again && at.has(form.again) && at.get(form.again) !== form.documents.get(form.again)) { form.documents = await documentsOf(form.page.frames()); form.again = null; }
    return [main, frame].every(each => at.get(each) !== null && at.get(each) === form.documents.get(each));
  }
  async function take(form, pressed, input) {
    if (form.state !== 'asking') say(form, 'asking');
    const permit = await within(gatePersonPress(input, {reserve: job => reserve(job, form.attempt)}), askMs) || {submit: false, reason: 'reserve_failed'};
    const reason = permit.submit ? personRefusal({...input, status: form.status, now: now()}) : permit.reason;   // asked again: the answer took its time
    if (form.status) say(form, 'refused', 'blocked_status');
    else if (!permit.submit || reason) say(form, permit.final ? 'refused' : 'idle', reason);   // only a permit sends: a refusal may carry no reason of the press (a hold that ended)
    else { say(form, 'sent'); egress?.allowOnce(input.from, PRESS_WINDOW_MS); return true; }
    return false;
  }
  return {
    /** From now on this page is `jobId`'s held form; a form filled again gets its new page. `save(read)`: puts the page as it stands at the site (held-save.mjs). */
    async hold(jobId, page, save = null) {
      for (const [each, form] of forms) if (form.job === jobId) { form.saver?.end(); forms.delete(each); }
      const form = {job: jobId, page, documents: await documentsOf(page.frames()), again: null, attempt: crypto.randomUUID(), state: 'idle', reason: '', status: 0, press: null, looking: null, sending: null, sentFrame: null, own: null, resting: null, turn: 0, check: false, confirmed: false, at: null, viewers: new Set(), reporting: Promise.resolve()};
      if (save) form.saver = createSaver({save, read: handoffOf, idle: () => form.state === 'idle', log});
      forms.set(page, form);
      page.on('request', request => {   // the press opened another page: that page's sends are not this press's
        if (!request.isNavigationRequest() || request.method() !== 'GET') return;
        const frame = request.frame(), main = page.mainFrame();
        if ([main, form.press?.frame].includes(frame)) form.press = null;
        if ([main, form.again].includes(frame)) form.again = null;
      });
    },
    /**
     * A page just held shows a check's frame: is it one the person must pass, or only a corner badge? The judge says, and the site hears it before the run ends, so the message that a form waits can name the check.
     * Why (24 Dec 2026): a check was reported only after the person's Send, and that message had gone long before.
     */
    async lookForCheck(page) {
      const form = forms.get(page), turn = form?.turn;
      if (!form) return;
      const found = await within(Promise.resolve().then(() => find(page)).catch(() => null), findMs);
      if (found && form.turn === turn && !form.own) checked(form, found.check === true);
      await form.reporting;
    },
    /** beforePress(message): asked before the page gets a press; onOpen(say) -> the end: the viewer hears where the form stands, now and at each step. */
    view(page) {
      const form = forms.get(page);
      if (!form) return {};
      const onOpen = viewer => { form.viewers.add(viewer); viewer({state: form.state, reason: form.reason, confirmed: form.confirmed, at: form.at}); if (form.check) viewer({check: true}); return () => form.viewers.delete(viewer); };
      return {beforePress: message => (isPress(message) ? press(form, message) : undefined), onOpen, onSend: () => this.send(page), onEdited: () => { lookAgain(form); form.saver?.touched(); }, listFields: true};
    },
    /** The person's Send from the app: one click on the page's own sending button, and allow() below does the rest. `idle` is said only when nothing left the browser. */
    async send(page) {
      const form = forms.get(page);
      if (!form || form.own || form.state !== 'idle') return;
      const own = form.own = {}, heard = new Promise(done => { own.heard = () => done(true); });
      let left = false, toSite = false;
      const watch = request => { if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return; left = true; if ([page.url?.(), form.sentFrame?.url()].some(url => hostOf(url) === hostOf(request.url()))) toSite = true; };
      try {
        form.press = null;
        say(form, 'asking');
        const found = await within(Promise.resolve().then(() => find(page)).catch(() => null), findMs);
        if (found?.check) { checked(form, true); return say(form, 'idle', 'not_pressed'); }
        if (!found) return say(form, 'idle', 'no_submit');
        if (!await sameDocuments(form, found.frame)) return say(form, 'idle', 'other_page');
        form.sentFrame = found.frame;
        page.on('request', watch);
        form.press = {at: now(), frame: found.frame, reason: ''};
        const clicked = await found.click().then(() => true, () => false);
        if (await within(heard, heardMs)) return undefined;   // the gate and the page's answer say the rest
        form.press = null;
        if (await readAfter(form, found.frame, {went: left})) return undefined;   // sent by a request the net does not take for a submit
        // A check stands: what it sends to its own maker is not the application, which never passed the gate.
        return say(form, ...((form.check ? toSite : left) ? ['sent', 'no_answer'] : ['idle', clicked ? 'not_pressed' : 'not_a_button']));
      } finally { page.off?.('request', watch); form.own = null; }
    },
    async allow(request) {
      const form = formOf(request), pressed = form?.press;
      if (!pressed || (form.state !== 'idle' && !(form.own && form.state === 'asking')) || !sameFrame(pressed, request)) return false;
      form.press = null;   // one press, one request
      form.own?.heard();
      const input = {job: form.job, from: pressed.frame.url(), to: request.url(), pressedAt: pressed.at, status: form.status, now: now()}, reason = pressed.reason || personRefusal(input);
      if (reason) { say(form, 'idle', reason); return false; }
      if (!await take(form, pressed, input)) return false;
      form.sending = request;
      form.sentFrame = request.isNavigationRequest() ? request.frame() : pressed.frame;   // the frame that shows the answer
      return true;
    },
    answered(response) {
      const request = response.request(), form = formOf(request), status = response.status();
      if (!form) return;
      if (request === form.sending) { form.sending = null; if (NOT_TAKEN.includes(status) && request.isNavigationRequest()) form.again = request.frame(); if (status < 400) arrived(form, request, status); else say(form, ...outcomeOf(status)); }
      // Only the page itself refusing us ends the form, as in Full automation (auto-night.mjs refusedBy): a page's own background 401 ("is this visitor signed in?") is ordinary, and `refused` is final. A refused send counts above, whatever its kind.
      else if (request.isNavigationRequest() && !request.frame().parentFrame() && BLOCKED_STATUS.includes(status) && form.state !== 'sent') { form.status = status; if (form.state === 'idle') say(form, 'refused', 'blocked_status'); }   // CLAUDE.md "Safety": never tried again
    },
    failed(request) { const form = formOf(request); if (form && request === form.sending) { form.sending = null; say(form, 'sent', 'no_answer'); } },
    stateOf(jobId) { const form = [...forms.values()].find(each => each.job === jobId); return form ? {state: form.state, reason: form.reason} : null; },
  };
}
