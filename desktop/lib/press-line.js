// One app.log line for every Submit press and its result, codes only: how often a send ends confirmed, at a check, refused or unknown (A90).
import {siteOf} from './application-report.js';
import {log as appLog} from './log.js';
import {waitsAfterRefusal} from './named-refusal.js';

// Never text from a page, a name or an answer: the site's host, fixed codes and seconds. A later result of the same press is one more line with the same `press`.
// With the usage data (owner, 21 Dec 2026) only the known form system or "other", browser, who pressed, result and seconds go: see usageOf.
const PREFIX = 'submit press';
const UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason id, not page knowledge
const chromePresses = new Map();   // job url -> the person's press in their own Chrome still waiting for a result
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };
const seconds = (from, to) => (from && to > from ? {seconds: Math.round((to - from) / 1000)} : {});

let report = () => {};
// Why (21 Dec 2026, owner: "yes to all", point 3; asked for every install by coordinator 27): an unconfirmed Send says which kind it was, in `result`, as one of these fixed codes (check_failed: the site could not verify its check, A151) and in no new field. A Send that never left the page (unsent, A128, 22 Dec 2026) goes as form_still: a new code would be new data.
const AFTER_RESULT = {form: 'form_still', unsent: 'form_still', moved: 'moved_on', refused: 'site_refused', spam: 'spam', check_failed: 'check_failed'};
/** What goes with the usage data for one line: these five and nothing else, so a new field of the log line never leaves the computer by itself. Pure. */
export const usageOf = ({host, browser, by, result, after, seconds: took}) => ({site: siteOf(`https://${host}/`), browser, by, result: (result === 'unknown' && AFTER_RESULT[after]) || result, ...(took ? {seconds: took} : {})});
/** `send(props)` hears every line from now on. */
export const reportPresses = send => { report = line => send(usageOf(line)); };
const write = (log, line) => { log('apply', PREFIX, line); report(line); };

/** A stored run's result after a press: 'pending' | 'confirmed' | 'check' | 'unknown', or '' while it says nothing about the press. Pure. */
export function resultOf(state) {
  if (state.state === 'receipt_confirmed') return 'confirmed';
  if (state.state === 'submitting') return 'pending';
  if (/^(captcha_|bot_check)/.test(state.reason || '')) return 'check';   // words-ok: our own hand-off reason ids, not page knowledge
  return state.reason === UNKNOWN || waitsAfterRefusal(state) ? 'unknown' : '';
}

// A send from our servers holds no attempt of this computer; with no confirmation it holds only when it was handed to them (cloudAt).
const fromOurServers = state => state.via === 'cloud' || state.cloudAt > 0 && !state.attempt && !state.humanSubmittedAt;
const pressOf = (state, result) => state.attempt || state.cloudAttempt
  || (fromOurServers(state) && (result === 'unknown' || result === 'confirmed') ? `cloud-${state.cloudAt}` : String(state.humanSubmittedAt || '') || (waitsAfterRefusal(state) ? state.refusedPress : ''));

const lineOf = (url, state, result) => ({
  host: hostOf(url), mode: state.mode || '', browser: fromOurServers(state) ? 'cloud' : state.pressShown ? 'hidden-window' : 'hidden', by: state.humanPressAt || state.humanSubmittedAt ? 'person' : 'app', result,
  ...(state.afterPress || waitsAfterRefusal(state) ? {after: state.afterPress || 'form'} : {}),
});

/** The store's own lines: `saved(app, state)` hears every state it writes, `chrome(url, press, refused)` the person's Submit in their own Chrome. */
export function createPressLines({log = appLog, now = Date.now} = {}) {
  const said = new Map();   // Application id -> the press last said and what was said of it
  const say = line => write(log, line);
  function saved(app, state) {
    const result = resultOf(state), press = pressOf(state, result), last = said.get(app.id);
    if (!press) {
      // The click did not happen (covered, not found): the form is back at Ready and no attempt was used.
      if (last?.result === 'pending' && state.state === 'ready_for_review') { said.delete(app.id); say({...last.line, result: 'not_pressed'}); }
      return;
    }
    if (!result || (state.unsurePress && result !== 'confirmed' && last?.press !== press)) return;   // a form filled again after a press an earlier run of the app already told: not a second press (27, 21 Dec 2026: counted again after each restart, "seconds 9484")
    const line = {press: press.slice(0, 40), ...lineOf(app.url, state, result), ...(result === 'pending' ? {} : seconds(state.submittedAt, state.receiptAt || state.handoffAt))};
    if (last?.press === press && last.result === result && last.line.after === line.after) return;
    said.set(app.id, {press, result, line});
    say(line);
  }
  function chrome(url, press, refused) {
    const line = {press: String(press), host: hostOf(url), mode: 'standard', browser: 'own-chrome', by: 'person'};
    if (refused) { chromePresses.delete(url); say({...line, result: 'refused', ...seconds(press, now())}); return; }
    if (chromePresses.get(url)?.press === line.press) return;   // a button's click and its form's submit event are one press, told twice
    chromePresses.set(url, line);
    say({...line, result: 'pending'});
  }
  return {saved, chrome};
}

/** The site confirmed the application whose Submit the person pressed in their own Chrome: says so once; nothing when no press of it is waiting. */
export function confirmedInChrome(url, {log = appLog, now = Date.now} = {}) {
  const line = chromePresses.get(url);
  if (!line) return;
  chromePresses.delete(url);
  write(log, {...line, result: 'confirmed', ...seconds(Number(line.press), now())});
}
