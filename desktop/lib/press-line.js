// One app.log line for every Submit press and its result, codes only: how often a send ends confirmed, at a check, refused or unknown (A90).
import {log as appLog} from './log.js';

// Never text from a page, a name or an answer: the site's host, fixed codes and seconds. A later result of the same press is one more line with the same `press`.
const PREFIX = 'submit press';
const UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason id, not page knowledge
const chromePresses = new Map();   // job url -> the person's press in their own Chrome still waiting for a result
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };
const seconds = (from, to) => (from && to > from ? {seconds: Math.round((to - from) / 1000)} : {});

/** A stored run's result after a press: 'pending' | 'confirmed' | 'check' | 'unknown', or '' while it says nothing about the press. Pure. */
export function resultOf(state) {
  if (state.state === 'receipt_confirmed') return 'confirmed';
  if (state.state === 'submitting') return 'pending';
  if (/^(captcha_|bot_check)/.test(state.reason || '')) return 'check';   // words-ok: our own hand-off reason ids, not page knowledge
  return state.reason === UNKNOWN ? 'unknown' : '';
}

// A send from our servers holds no attempt of this computer; with no confirmation it holds only when it was handed to them (cloudAt).
const fromOurServers = state => state.via === 'cloud' || state.cloudAt > 0 && !state.attempt && !state.humanSubmittedAt;
const pressOf = (state, result) => state.attempt || state.cloudAttempt
  || (fromOurServers(state) && (result === 'unknown' || result === 'confirmed') ? `cloud-${state.cloudAt}` : String(state.humanSubmittedAt || ''));

const lineOf = (url, state, result) => ({
  host: hostOf(url), mode: state.mode || '', browser: fromOurServers(state) ? 'cloud' : state.pressShown ? 'hidden-window' : 'hidden', by: state.humanPressAt || state.humanSubmittedAt ? 'person' : 'app', result,
  ...(state.afterPress ? {after: state.afterPress} : {}),
});

/** The store's own lines: `saved(app, state)` hears every state it writes, `chrome(url, press, refused)` the person's Submit in their own Chrome. */
export function createPressLines({log = appLog, now = Date.now} = {}) {
  const said = new Map();   // Application id -> the press last said and what was said of it
  const write = line => log('apply', PREFIX, line);
  function saved(app, state) {
    const result = resultOf(state), press = pressOf(state, result), last = said.get(app.id);
    if (!press) {
      // The click did not happen (covered, not found): the form is back at Ready and no attempt was used.
      if (last?.result === 'pending' && state.state === 'ready_for_review') { said.delete(app.id); write({...last.line, result: 'not_pressed'}); }
      return;
    }
    if (!result) return;
    const line = {press: press.slice(0, 13), ...lineOf(app.url, state, result), ...(result === 'pending' ? {} : seconds(state.submittedAt, state.receiptAt || state.handoffAt))};
    if (last?.press === press && last.result === result && last.line.after === line.after) return;
    said.set(app.id, {press, result, line});
    write(line);
  }
  function chrome(url, press, refused) {
    const line = {press: String(press), host: hostOf(url), mode: 'standard', browser: 'own-chrome', by: 'person'};
    if (refused) { chromePresses.delete(url); write({...line, result: 'refused', ...seconds(press, now())}); return; }
    if (chromePresses.get(url)?.press === line.press) return;   // a button's click and its form's submit event are one press, told twice
    chromePresses.set(url, line);
    write({...line, result: 'pending'});
  }
  return {saved, chrome};
}

/** The site confirmed the application whose Submit the person pressed in their own Chrome: says so once; nothing when no press of it is waiting. */
export function confirmedInChrome(url, {log = appLog, now = Date.now} = {}) {
  const line = chromePresses.get(url);
  if (!line) return;
  chromePresses.delete(url);
  log('apply', PREFIX, {...line, result: 'confirmed', ...seconds(Number(line.press), now())});
}
