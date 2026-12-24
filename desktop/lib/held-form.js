// The app's connection to a form our server keeps open for the person: it opens the live view, comes back by itself after a drop, and says why when the form is over (private spec 2026-12-21-always-on-held-forms.md, 4/5).
// Design: the site's answer (lib/server-form-answer.js) is the one owner of "is it held, and what became of the press"; the socket only carries pictures, the person's hands and the same press. Every connect asks the site first,
//   so a form that ended while the computer slept says so instead of retrying. States told to the window: connecting -> open -> (offline -> connecting)* -> ended.
// Invariants: Send is one message, given only on an open connection while the site's side is idle; it is never queued, never kept for the next connection and never repeated by the app. The person's hands are not queued either.
//   Codes and counts only in the log. Guard: test/unit/ready-fill/held-form.test.js.
import {heldAnswer, nextOf, pressOf} from './server-form-answer.js';

export const WAITS = [1000, 2000, 5000, 10000, 30000];   // between tries after a drop; the last one repeats while the form's day runs
const HANDS = new Set(['mouse', 'key', 'choose', 'file']);

/**
 * `ask(job)` -> the site's answer {ok, form, press} or {ok: false, status?}; `connect(job, {message, closed})` -> {send(object), close()} once open, throws when it cannot;
 * `pressing(job, leaves)` -> bool, asked before the Send leaves (true: write down that it may) and told when it then could not leave (false);
 * `tell(job, event)`: {kind: 'state', link, form, press, next} at each change, and every other live view message as it came.
 * -> {look(job) (what the site says of it, opening nothing; the open view's own state when there is one), open(job), input(job, message) -> bool, send(job) -> {ok, why?} (a promise), state(job), close(job)}. None throws.
 */
export function createHeldForms({ask, connect, tell, pressing = async () => true, log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout}) {
  const views = new Map();   // job -> its view; a view replaced or closed is stale at its next await
  const live = view => views.get(view.job) === view;
  const shown = ({link, form, press, sending}) => ({link, form, press, next: sending ? 'wait' : nextOf(press)});
  const say = (view, patch = {}) => { Object.assign(view, patch); if (live(view)) tell(view.job, {kind: 'state', ...shown(view)}); };

  function later(view) {
    const wait = WAITS[Math.min(view.tries, WAITS.length - 1)];
    view.tries += 1;
    view.timer = setTimer(() => run(view), wait);
  }
  function end(view, form) {
    say(view, {link: 'ended', form});
    log('held form over', {why: form.ended});
    views.delete(view.job);
  }
  function message(view, line, given) {
    if (!live(view) || view.line !== line) return;
    if (given?.kind === 'press') {
      view.sending = false; say(view, {press: pressOf(given)});
      if (given.reason === 'reserve_failed') ask(view.job).then(got => { if (got?.ok && live(view) && view.line === line) say(view, {form: {...view.form, paused: heldAnswer(got).form.paused}}); }, () => {});   // no answer, or sending is paused for everyone: the site knows which
      return;
    }
    if (given?.kind === 'check') { say(view, {form: {...view.form, check: given.check === true}}); return; }
    tell(view.job, given);
  }
  function dropped(view, line) {
    if (!live(view) || view.line !== line) return;
    Object.assign(view, {socket: null, line: null, sending: false});
    say(view, {link: 'offline'});
    later(view);
  }
  async function run(view) {
    if (!live(view)) return;
    const got = await ask(view.job).catch(() => ({ok: false}));
    if (!live(view)) return;
    // Only an answer about this form ends it: no answer, or a fault of the site, is a connection to try again.
    if (!got?.ok) { say(view, {link: 'offline'}); later(view); return; }
    const {form, press} = heldAnswer(got);
    if (!form.held) { view.press = press; end(view, form); return; }
    say(view, {link: 'connecting', form, press});
    const line = view.line = Symbol('line');
    try {
      const socket = await connect(view.job, {message: given => message(view, line, given), closed: () => dropped(view, line)});
      if (!live(view)) { socket.close(); return; }
      if (view.line !== line) return;   // closed again before it was handed over: the next try is under way
      Object.assign(view, {socket, tries: 0});
      say(view, {link: 'open'});
    } catch { dropped(view, line); }
  }
  const close = job => {
    const view = views.get(job);
    if (!view) return;
    views.delete(job);
    clearTimer(view.timer);
    view.socket?.close();
  };
  return {
    async look(job) {
      if (views.has(job)) return shown(views.get(job));
      const got = await ask(job).catch(() => ({ok: false})), {form, press} = heldAnswer(got?.ok ? got : {form: {held: true}});
      return shown({link: !got?.ok ? 'offline' : form.held ? 'closed' : 'ended', form, press});
    },
    async open(job) {
      close(job);
      const view = {job, link: 'connecting', form: heldAnswer({form: {held: true}}).form, press: pressOf(), tries: 0, timer: null, socket: null, line: null, sending: false};
      views.set(job, view);
      say(view);
      await run(view);
      return shown(view);
    },
    /** The person's mouse, keys, a list's choice or a file. Not taken while a Send is on its way; taken again after it, as a site may ask for a check then (the server's gate lets no second send out). */
    input(job, given) {
      const view = views.get(job);
      if (!view?.socket || view.sending || view.press.state === 'asking' || !HANDS.has(given?.t)) return false;
      view.socket.send(given);
      return true;
    },
    /** The person's Send: our server presses the form's own Submit, once. */
    async send(job) {
      const view = views.get(job), socket = view?.socket;
      if (!view?.socket) return {ok: false, why: 'offline'};
      if (view.sending || nextOf(view.press) !== 'send') return {ok: false, why: 'busy'};
      view.sending = true;
      say(view);   // the window says so at once, before the server's first word
      const written = await pressing(job, true).catch(() => false), here = live(view) && view.socket === socket;
      if (!written || !here) {
        if (written) await pressing(job, false).catch(() => false);
        if (here) { view.sending = false; say(view); }
        return {ok: false, why: written ? 'offline' : 'not_written'};
      }
      socket.send({t: 'send'});
      log('held form: Send pressed', {});
      return {ok: true};
    },
    state: job => (views.has(job) ? shown(views.get(job)) : null),
    close,
  };
}
