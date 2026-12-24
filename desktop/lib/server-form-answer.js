// What our site and a held form's live view say about a form our server keeps open (Always on; private spec jobadabra-lab docs/superpowers/specs/2026-12-21-always-on-held-forms.md, 4/5), read into fixed words.
// The list was agreed with the site's side (23 Dec 2026). Pure: no I/O, no window words. Guard: test/unit/ready-fill/held-form.test.js.
// Invariants: a word this app does not know is never read as "sent" or as "press again"; "sent" needs `confirmed: true`, the employer's own confirmation, never the site's answer alone.

const ENDED = new Set(['hold_over', 'consent_withdrawn', 'server_stopped', 'not_held']);
const STATES = new Set(['idle', 'asking', 'sent', 'refused']);
const time = value => (Number.isFinite(value) ? value : Date.parse(value) || 0);
const object = value => (value && typeof value === 'object' ? value : {});

/** The site's or the live view's word on the one press. An unknown state counts as sent without a confirmation: the person is asked, and nothing is pressed again. */
export function pressOf(given) {
  if (!given) return {state: 'idle', reason: '', at: 0, confirmed: false};
  const {state, reason, at, confirmed} = object(given), known = STATES.has(state);
  return {state: known ? state : 'sent', reason: known ? (typeof reason === 'string' ? reason.slice(0, 40) : '') : 'unknown', at: time(at), confirmed: known && state === 'sent' && confirmed === true};
}

/** The site's answer about one form -> {form: {held, until, ended, copyUntil, check, paused?}, press}. `paused`: sending is stopped for everyone for now (the site's stop switch); the form is safe. A form not held always carries why; an unknown why is `not_held`. `untold`: it is over and nothing was said of a press, so it proves none. */
export function heldAnswer(given) {
  const {form: said, press: told} = object(given), form = object(said), held = form.held === true && !form.ended;
  return {form: {held, until: time(form.until), ended: held ? '' : ENDED.has(form.ended) ? form.ended : 'not_held', copyUntil: time(form.copyUntil), check: form.check === true, ...(held && form.paused === true ? {paused: true} : {})}, press: {...pressOf(told), ...(!held && !told ? {untold: true} : {})}};
}

const AGAIN = new Set(['', 'not_a_button', 'not_pressed', 'reserve_failed', 'not_taken']);
const AFTER = {moved_on: 'moved', form_open: 'form'};   // what the page was after the press, without a confirmation: the words of lib/after-send.js
const HERE = new Set(['other_host', 'other_page', 'send_not_allowed_here', 'ceiling', 'no_submit']);   // our server's own refusals, before any press
/** What the person can do after `press`: 'send' (Send may be pressed), 'wait', 'sent', 'moved' (the page went on: Sent, not confirmed yet), 'form' (it still shows the form: the person's turn), 'ask' (did it go?), 'refused' (the employer's site), or 'here' (this computer goes on with it). */
export function nextOf(press) {
  if (press.state === 'asking') return 'wait';
  if (press.state === 'sent') return press.confirmed ? 'sent' : AFTER[press.reason] || (press.reason ? 'ask' : 'wait');
  if (press.state === 'refused') return press.reason === 'blocked_status' ? 'refused' : HERE.has(press.reason) || (press.reason && AGAIN.has(press.reason)) ? 'here' : 'ask';
  return AGAIN.has(press.reason) ? 'send' : 'here';   // idle is the server's own word that nothing left, whatever the reason
}
