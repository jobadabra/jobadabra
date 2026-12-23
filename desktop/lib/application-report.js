// One PostHog event per application, `application`: how it was started, how far it came, how it ended and the exact reason, so "started → filled → ready → sent" can be read per mode.
// Why (owner, 21 Dec 2026, asked through coordinator 27: "Yes, build it (Recommended)"): in 30 days 18 of 30 background runs ended as "incomplete-or-uncertain", which names no cause, and no send by Background or Full automation was counted at all.
// How to read it: `attempt` is one application. It says "started" once, then speaks again when it comes to rest or ends; the LAST event of an attempt is its result (a form handed to the person may still be sent later).
// It only watches, beside lib/apply-flow-watch.js and on the same two signals: the session list's changes and each form report. Nothing in applying reads it.
// Invariants: only words from the lists here, two flags, whole seconds and a hash of our own random session id leave; never an address, employer, job, question, answer or page text; it never throws into its caller;
//   a site is one of our known form systems (lib/control-events.js boardName) or "other", never its address or a hash of it. Guard: test/unit/main/application-report.test.js.
import crypto from 'node:crypto';
import {CHECKED, codeOf, DEAD_END, ENDED_BY_PERSON, FAILED, HANDED, TURN} from './apply-flow-watch.js';
import {boardName} from './control-events.js';
import {FLOWS} from './flow-health.js';

export const MODES = ['standard', 'background', 'full-automation', 'apply-for-me'];
export const ENDS = ['started', 'sent', 'handed', 'failed', 'stopped'];
export const AFTERS = ['finished', 'left', 'returned'];   // what came of a hand-over within a day: the person sent it, left it, or it came back to them again
const AFTER_MS = 24 * 60 * 60_000;
const STEPS = ['open', 'fill', 'ready', 'send'];
const REST_MS = 60_000;   // a form report may follow its hand-over by some seconds, and a fill says many states on its way: only one that stands this long is told
// Why the page check held a form (lib/background-apply-words.js HOLDS), in our words.
const HOLD = {password_field: 'password', file_not_in: 'file', letter_pending: 'letter', unread_draft: 'draft-not-read', declared_without_fact: 'statement-not-saved'};   // words-ok: our own hold ids, not page knowledge
const PRECISE = ['required-question', 'consent', 'nothing-filled', 'needs-you', 'check-unsure', 'ready-to-send', 'ai-stopped', 'app-closed', 'linkedin-paused', 'linkedin-off', 'linkedin-signin', 'linkedin-signed-out', ...Object.values(HOLD)];
/** Every reason that may leave; any other one is "other". The check's own "incomplete or uncertain" is never one: `whyHeld` says what it was. */
export const REASONS = new Set([...FLOWS.background.reasons, ...FLOWS.apply.reasons, ...PRECISE].filter(reason => reason !== codeOf(CHECKED)));

const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };
/** The form system of an address: a known one's name, else "other". Pure. */
export const siteOf = url => { const name = boardName(hostOf(url)); return !name || name.startsWith('h:') ? 'other' : name; };
const answered = form => !!form && !form.account && form.total > 0 && form.left < form.total;

/** What a form still wants of the person, from its last report (lib/review.js) and the page check's holds; '' when nothing is left. Pure. */
export function whyHeld(form, held = []) {
  const hold = held.map(word => HOLD[word]).find(Boolean);
  if (hold) return hold;
  if (form?.account) return 'account';
  if (!answered(form)) return 'nothing-filled';
  const asks = (form.asks || []).filter(ask => ask.required);
  if (asks.some(ask => !ask.agreement && ask.type !== 'file')) return 'required-question';
  if (asks.some(ask => ask.type === 'file')) return 'file';
  if (asks.length) return 'consent';
  if (form.left > 0) return 'required-question';
  return form.needs || form.manual?.length ? 'needs-you' : '';
}

const end = (ended, reason = '') => ({ended, reason});
// A run in Jobadabra's browser, by its saved state.
function backgroundEnd({state, reason, held}, form) {
  if (state === 'receipt_confirmed') return end('sent');
  if (state === 'ready_for_review') return end('handed', 'ready-to-send');
  if (state === 'cloud') return end('handed', 'cloud');
  if (!HANDED.has(state)) return end('started');
  if (ENDED_BY_PERSON.has(reason)) return end('stopped');
  if (reason === CHECKED) { const why = whyHeld(form, held) || 'check-unsure'; return end(why === 'nothing-filled' ? 'failed' : 'handed', why); }
  return end(FAILED.has(reason) ? 'failed' : 'handed', codeOf(reason));
}
// A form in the person's Chrome: filled, it is theirs to finish and send.
function standardEnd({stuck, stopSource}, form) {
  if (stuck === 'stopped') return stopSource === 'user' ? end('stopped') : end('failed', 'extension-stopped');
  if (stuck === 'ai_stopped') return end('failed', 'ai-stopped');
  if (TURN[stuck]) return end('handed', TURN[stuck]);
  if (DEAD_END[stuck]) return end('failed', DEAD_END[stuck]);
  return answered(form) ? end('handed', whyHeld(form) || 'ready-to-send') : end('started');
}
/** How the application stands now. `view`: the session as the window gets it (lib/terminals.js); `form`: its last form report. -> {ended, reason}. Pure. */
export function endOf(view, form) {
  if (view.outcome) return view.outcome === 'submitted' ? end('sent') : end('stopped');
  return view.background ? backgroundEnd(view.background, form) : standardEnd(view, form);
}

/** How far it came, never back: `far` is the furthest step before. Pure. */
export function stepOf(view, form, {ended, reason}, far = 'open') {
  const state = view.background?.state;
  const now = ended === 'sent' || state === 'submitting' || reason === 'submission-outcome-unknown' ? 'send'
    : reason === 'ready-to-send' || state === 'waiting_to_submit' ? 'ready' : answered(form) ? 'fill' : 'open';
  return STEPS[Math.max(STEPS.indexOf(now), STEPS.indexOf(far))];
}

/**
 * The reporter of one app run. `track(name, props)` is PostHog's (lib/analytics.js), which sends nothing with Technical reports off; `bySchedule(session)` says whether Apply for me started it.
 * `formOf(session)`: the last form report kept from an earlier run (lib/review.js). -> {restored(views), session(event, view), form(state), outcome({id, outcome}), flush()}; `flush` tells what still waits, before the app closes. None ever throws.
 */
export function createApplicationReport({track, record = () => {}, counted = () => {}, bySchedule = () => false, formOf = () => null, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, soon = queueMicrotask}) {
  const items = new Map();   // session id -> {view, form, step, told, timer, forMe}

  const modeOf = item => (!item.view.background ? 'standard' : item.view.background.mode !== 'auto' ? 'background' : item.forMe ? 'apply-for-me' : 'full-automation');
  // What makes it news: another ending or another state of the run. A question answered since then is not: the first reason is the one that stopped it.
  const newsOf = (item, {ended}) => [ended, ended === 'started' ? '' : item.view.background?.state, ended === 'started' ? '' : item.view.background?.reason].join('|');

  function tell(item) {
    clearTimer(item.timer);
    item.timer = null;
    const {ended, reason} = endOf(item.view, item.form), news = newsOf(item, {ended});
    if (news === item.told) return;
    item.told = news;
    item.forMe ||= bySchedule(item.view.id) === true;
    send(item, ended, reason);
    afterOf(item, ended, reason);
  }

  const send = (item, ended, reason) => {
    const seconds = Math.max(0, Math.round((now() - Date.parse(item.view.startedAt)) / 1000));
    const word = !reason || REASONS.has(reason) ? reason : 'other';
    const url = item.view.url || item.form?.url;
    quietly(() => {
      const facts = record({session: item.view.id, url, mode: modeOf(item), ended, reason: word, form: item.form});   // the job's own record, on this computer (lib/reliability-records.js)
      if (ended !== 'started') counted({facts, url, mode: modeOf(item)});   // its counts, with the technical reports (lib/application-counts.js)
    });
    track('application', {attempt: attemptOf(item), mode: modeOf(item), ended, step: item.step,
      ...(word ? {reason: word} : {}), site: siteOf(item.form?.url || item.view.url), ...(Number.isFinite(seconds) ? {seconds} : {}),
      filled: item.step !== 'open', ready: ['ready', 'send'].includes(item.step)});
  };
  const attemptOf = item => crypto.createHash('sha256').update(String(item.view.id)).digest('hex').slice(0, 12);
  // What came of a hand-over (owner, 21 Dec 2026: "act on them before user stop using the app"): within a day it is finished (sent), left (stopped, failed, closed, or nothing in the day) or returned (handed to the person again
  // after going back to work). One word per hand-over, on the same event with its first reason, so a hand-over that is never finished shows which reason it was.
  function afterOf(item, ended, reason) {
    const open = item.handed;
    if (ended === 'handed') {
      if (open?.back) settle(item, 'returned');
      if (!item.handed) { item.handed = {reason, back: false, at: now()}; item.afterTimer = setTimer(() => quietly(() => settle(item, 'left')), AFTER_MS); item.afterTimer?.unref?.(); }
    } else if (open && ended === 'started') open.back = true;
    else if (open && ended === 'sent') settle(item, 'finished');
    else if (open && (ended === 'stopped' || ended === 'failed')) settle(item, 'left');
  }
  function settle(item, after) {
    const open = item.handed;
    if (!open) return;
    clearTimer(item.afterTimer);
    item.handed = item.afterTimer = null;
    const waited = Math.max(0, Math.round((now() - open.at) / 1000));
    track('application_after', {attempt: attemptOf(item), mode: modeOf(item), reason: REASONS.has(open.reason) ? open.reason : 'other', after, seconds: waited});
  }

  function look(item) {
    const at = endOf(item.view, item.form);
    item.step = stepOf(item.view, item.form, at, item.step);
    if (newsOf(item, at) === item.told) { clearTimer(item.timer); item.timer = null; return; }
    if (!item.told || ['sent', 'stopped'].includes(at.ended)) { tell(item); return; }
    if (item.timer) return;
    item.timer = setTimer(() => quietly(() => tell(item)), REST_MS);
    item.timer?.unref?.();
  }

  // One that came to rest in an earlier run of the app said so then: seen again, it is no news.
  function first(item) {
    const at = endOf(item.view, item.form), since = item.view.background?.handoffAt || Date.parse(item.view.startedAt);
    if (['handed', 'failed', 'stopped'].includes(at.ended) && now() - since > REST_MS) item.told = newsOf(item, at);
    look(item);
  }
  // The applications an earlier run of the app left (lib/terminals.js restore announces none): known from the start and told already, so only what happens to them now is news. A send is often the first word of one.
  function restored(views) {
    for (const view of views.filter(each => each.kind === 'form' && !items.has(each.id))) {
      const item = {view, form: formOf(view.id), step: 'open', told: '', timer: null, forMe: false}, at = endOf(view, item.form);
      items.set(view.id, Object.assign(item, {step: stepOf(view, item.form, at), told: newsOf(item, at)}));
    }
  }
  function session(event, view) {
    if (event !== 'update' || !view?.id || view.kind !== 'form') { if (view?.removed) gone(view.id); return; }
    if (view.removed) { gone(view.id); return; }
    const known = items.get(view.id), item = known || {form: formOf(view.id), step: 'open', told: '', timer: null, forMe: false};
    item.view = view;
    if (known) { look(item); return; }
    items.set(view.id, item);
    soon(() => quietly(() => first(item)));   // a background run gets its mark right after it joins the list
  }
  // Taken off the list. One still at work was closed by the person; any other already said how it ended.
  function gone(id) {
    const item = items.get(id);
    if (!item) return;
    closed(item);
    // Taken off the list with its hand-over still open: in Jobadabra's browser the app sees every send, so it was left; a form in the person's Chrome may have been sent there, which the app cannot see: not told.
    if (item.view.background) settle(item, 'left'); else { clearTimer(item.afterTimer); item.handed = null; }
    items.delete(id);
  }
  function closed(item) {
    if (endOf(item.view, item.form).ended === 'started') item.view = {...item.view, outcome: 'closed'};
    tell(item);
  }
  // How it was settled (lib/terminals.js setOutcome, which the session list does not announce): a send counts whenever it comes; any other word ends only one still at work.
  function outcome({id, outcome: word}) {
    const item = items.get(id);
    if (!item || !word) return;
    if (word !== 'submitted') { closed(item); return; }
    item.view = {...item.view, outcome: word};
    look(item);
  }
  function form(state) {
    const item = items.get(state?.id);
    if (!item) return;
    item.form = state;
    look(item);
  }
  return {restored: views => quietly(() => restored(views)), session: (...args) => quietly(() => session(...args)), form: state => quietly(() => form(state)), outcome: info => quietly(() => outcome(info)), flush: () => quietly(() => { for (const item of items.values()) if (item.timer) tell(item); })};
}
const quietly = work => { try { work(); } catch { /* watching never breaks applying */ } };

let current = null;
/** Starts this app's one reporter (lib/telemetry-handlers.js); until then, in demo mode and in tests every call is a no-op. */
export const startApplicationReport = deps => { current = deps ? createApplicationReport(deps) : null; };
export const applicationReport = {restored: views => current?.restored(views), session: (...args) => current?.session(...args), form: state => current?.form(state), outcome: info => current?.outcome(info), flush: () => current?.flush()};
