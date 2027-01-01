// Did the person submit? (moved out of background.js, 8 Oct 2026): the submit press starts a short watch; a redirect or a change on the same page is read by the app, which decides
// if it is the site's confirmation. The address alone is not a submission, and a press that leaves the page unchanged is not one either. A FLOW FILE (docs/flows/applying.md).
// Guards: the confirmation, submit-outcome and tab-pages tests in desktop/test and the e2e row "the person submits a form" (npm run flows).
import {backgroundContext, backgroundChallenge, setBackgroundWatcher} from './background-apply.js';
import {holdForCheck} from './check-over.js';
import {plainWhy} from './ai-reply.js';
import {KEY} from './tab-identity.js';
import {LATE_CONFIRMATION_MS} from './tab-pages.js';
import {SUBMIT_WAIT_MS} from './tab-pages.js';
import {accountOutcomePending} from './account-step.js';
import {clickMoment} from './person-press.js';
import {readAfterPress} from './after-press-read.js';
import {trafficSince} from './press-traffic.js';
import {apiFor} from './flow.js';
import {confirmationOf} from './tab-pages.js';
import {decide} from './log.js';
import {forJob} from './tab-pages.js';
import {missedConfirmation} from './tab-pages.js';
import {pageFingerprint} from './tab-pages.js';
import {pageKey} from './tab-pages.js';
import {sessionGet} from './tab-memory.js';
import {settings} from './flow.js';
import {submissionOutcome} from './tab-pages.js';
import {tabArmed} from './tab-pages.js';
const LATE_STEP_MS = 5000;
const AFTER = new Set(['form', 'moved', 'refused', 'spam', 'check_failed']);   // what the app's read says a page that is no confirmation is (A63/A65); anything else is unknown ''
export {afterOwnSubmit} from './after-submit.js';   // the gate fill-flow.js and background.js read: its own module, below the flow (no import cycle)

export function createSubmitWatch(ctx) {
  // ended(tabId, confirmed): the watch's end. Confirmed: the Apply is over (the dim lifts); not a confirmation: the page is read as usual (the fill afterOwnSubmit held back).
  const {note, ended = async () => {}} = ctx;
  const notConfirmation = new Map();   // tab id -> the press the AI judged "no confirmation" (a middle step): its page goes back to the fill when the watch ends
  // The watch of press `pressAt` ended: a page the AI judged no confirmation is handed back to the fill (also one that kept its address: Gitar on #4573). An unread or unknown page is not.
  async function handBack(tabId, pressAt) {
    if (notConfirmation.get(tabId) !== pressAt) return;
    notConfirmation.delete(tabId);
    const key = `submit:${tabId}`, latest = await sessionGet(key);
    if (latest[key]?.at === pressAt) await chrome.storage.session.set({[key]: {...latest[key], closed: true}});   // the hold ends here, not when its 20 s run out (Gitar on #4573)
    await ended(tabId, false);
  }
  // Writes the watched press back only while it is still the tab's press. Why (31 Dec 2026, CI run 52931667368): the watch of a step's Continue wrote its record over the person's Submit, pressed while it
  // read the page; the confirmation was never asked and the job never marked. -> false when a newer press is there.
  async function keep(key, submit) {
    const {[key]: stored} = await sessionGet(key);
    if (stored?.at !== submit.at) return false;
    await chrome.storage.session.set({[key]: submit});
    return true;
  }
  // The read of a press that is still the tab's; a newer one has its own watch, so this one is done.
  const askStill = async (key, submit, ask) => ((await keep(key, submit)) ? ask() : {done: true});
  // Submitted? The submit press starts a short watch. A redirect or a change on the same page (a confirmation
  // message where the form was) is then read by the app. The address alone is not a submission, and a press
  // that leaves the page unchanged is not one either.
  const loggedMiss = new Set();
  const watching = new Map(); // tab id -> the submit press (its timestamp) this watch belongs to
  const checkSaid = new Map(); // tab id -> the press whose check the app was told about: once per press
  const ASK_LIMIT = 2;
  function logOnce(tabId, text, fields) {
    const key = `${tabId}:${text}:${fields.host || ''}/${fields.path || ''}/${fields.id || ''}`;
    if (loggedMiss.has(key)) return;
    loggedMiss.add(key);
    decide('submitted?', text, fields);
  }
  async function askAboutOutcome(tabId, tab, reading, gate, pressAt, {late = false} = {}) {
    // Why (10 Dec 2026, owner: "send the session id with every extension report (confirmation included) so a lost job URL never loses the job"): the session goes with the job.
    // A tab with no job is still never asked about (a background read's Apply press carries a read's id and no job: asking held the read, #4580's CI).
    const {[KEY.job(tabId)]: job = '', [KEY.session(tabId)]: session = ''} = await sessionGet([KEY.job(tabId), KEY.session(tabId)]);
    if (!job) {
      logOnce(tabId, 'submit, then the page changed, no job stored on this tab: not marked', {host: gate.host, path: gate.path});
      return {done: true};
    }
    if (await accountOutcomePending(tabId)) {   // the sign-up before this page has not been judged yet: this is its next page, not an application's confirmation
      logOnce(tabId, 'submit, then the page changed: an account step is waiting for its outcome, not asking whether it confirms', {host: gate.host, path: gate.path});
      return {done: false, after: ''};
    }
    decide('submitted?', `submit, then the page changed (${gate.why}): asking whether it confirms`, {host: gate.host, path: gate.path});
    try {
      const config = await settings();
      const background = await backgroundContext(tabId), submit = (await sessionGet(`submit:${tabId}`))[`submit:${tabId}`];
      if (background?.manual && submit?.automation && !late) return {done: true};   // `late`: the one later read of a handed-over press; it only reads, nothing is filled or sent
      const verdict = await apiFor(tabId, config, '/extension/confirmation', {method: 'POST', body: JSON.stringify({
        job, session, page: pageKey(tab.url), title: reading?.title || '', headings: reading?.headings || [], text: reading?.text || '', inputs: reading?.inputs || 0, background: background ? {...background, attempt: submit?.automation ? submit.attempt : '', humanAt: submit?.automation ? 0 : pressAt} : null,
      })});
      if (verdict.manual) { await backgroundChallenge(tabId, verdict.reason || 'captcha_runtime'); return {done: true}; }   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      if (!verdict.confirmation) {
        if (!verdict.error) notConfirmation.set(tabId, pressAt);
        decide('submitted?', verdict.error ? `page not read (${verdict.error}): not marked` : 'page is not a confirmation: not marked', {host: gate.host, path: gate.path});
        return {done: false, read: !verdict.error, after: AFTER.has(verdict.after) ? verdict.after : '', missing: verdict.after === 'form' && verdict.missing || []};   // missing: the site refused it and named these (A169)   // what the app's read says the page is (A63/A65); '' when unread or unclear
      }
      if (!verdict.ok) {
        decide('submitted', `the app refused it: ${verdict.error || 'not marked'}`, {host: gate.host, path: gate.path});
        return {done: true};
      }
      await chrome.storage.session.set({[`judged:${tabId}`]: pressAt});
      await chrome.storage.session.remove(`submit:${tabId}`);
      decide('submitted', 'marked Applied', {host: gate.host, path: gate.path});
      await note(tabId, '✈️ Submitted: marked Applied in Jobadabra and Notion.', pageKey(tab.url));
      notConfirmation.delete(tabId);
      await ended(tabId, true).catch(() => {});   // the Apply is over: the dim lifts; a failure here never reads as the mark failing (Gitar on #4573)
      return {done: true};
    } catch (error) {
      decide('submitted', `could not reach the app: ${error.message}`, {host: gate.host, path: gate.path});
      await note(tabId, `✈️ Submitted, but Jobadabra couldn't reach the app to mark it Applied (${plainWhy(error)}). Open Jobadabra to mark it Applied.`, pageKey(tab.url));
      return {done: true};
    }
  }
  // Why (21 Dec 2026, review on #5087; owner's rule "the AI decides what a page means"): a page that did not change is no proof the form is still open (a site may confirm in place), so the AI reads it like any other page after the press (again only when that read failed).
  // Its word (form, moved) goes with the hand-over; no word, or the AI unreachable, is "unknown" and the person is asked. A confirmation it finds is marked by askAboutOutcome and nothing is handed over.
  // A page already read (calls > 0) is not read again: it keeps the word that read gave.
  // A last read that failed (the AI busy) told nothing: it is read once more, within the press's two.
  async function settleUnchanged(tabId, tab, reading, gate, {key, submit, pressAt, calls, word, failed}) {
    if (!await keep(key, {...submit, closed: true})) return;
    const looked = calls && !(failed && calls < ASK_LIMIT) ? {done: false, after: word} : await askAboutOutcome(tabId, tab, reading, gate, pressAt);
    if (!looked.done) await handOver(tabId, looked.after, reading, gate, pressAt, true, looked.missing);
    logOnce(tabId, 'submit, page unchanged: not marked', {host: gate.host, path: gate.path});
  }
  // The person is asked, or told what the page was. A page that is not clearly refused or moved on is looked at once more when it changes.
  // `mayLook`: the press has had one AI read at most; the later read is its second and last.
  async function handOver(tabId, word, reading, gate, pressAt, mayLook, missing = []) {
    await backgroundChallenge(tabId, 'submission_outcome_unknown', word, Date.now(), false, 0, missing, await clickMoment(tabId, pressAt));
    if (mayLook && (word === '' || word === 'form')) lookLater(tabId, reading, gate, pressAt, word, missing.length > 0).catch(error => decide('submitted', `the later look failed: ${error.message}`, {host: gate.host}));
    const {left, statuses} = await trafficSince(tabId, pressAt);
    decide('submitted?', 'what left the page after the press', {host: gate.host, path: gate.path, after: word, left, statuses: statuses.join(' ')});
  }
  // Why (21 Dec 2026, live, A88; A169, 22 Dec 2026: after a refusal that named the missing fields, `named`, this look only marks a confirmation): the site's refusal ("flagged as possible spam") appeared about 30 s after the verdict "unknown", so it was never read. So the page is watched up to LATE_CONFIRMATION_MS after the press: one more AI look once it changed and settled; still the same form at the end, its own requests say whether anything was sent at all (A128, 22 Dec 2026).
  async function lookLater(tabId, reading, gate, pressAt, word, named) {   // named: a refusal already told; only a confirmation may still change it
    const seen = JSON.stringify(reading), from = (await chrome.tabs.get(tabId).catch(() => null))?.url || '';
    let last = seen, still = 0;
    while (Date.now() < pressAt + LATE_CONFIRMATION_MS) {
      await new Promise(resolve => setTimeout(resolve, LATE_STEP_MS));
      const {[`submit:${tabId}`]: submit, [`judged:${tabId}`]: judged} = await sessionGet([`submit:${tabId}`, `judged:${tabId}`]);
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (submit?.at !== pressAt || judged === pressAt || !tab?.url) return;   // a newer press, marked, or the tab is gone
      if (!submit.automation && tab.url !== from && (confirmationOf(tab.url) || (from && new URL(tab.url).origin !== new URL(from).origin))) return;   // a confirmation address is onTabSettled's to read; another site is the person going elsewhere
      const now = await readAfterPress(tabId, pressAt), text = JSON.stringify(now);
      still = text === last ? still + 1 : 0;
      last = text;
      if (!now || text === seen || still < 1) continue;   // unchanged, or still changing
      const looked = await askAboutOutcome(tabId, tab, now, gate, pressAt, {late: true});
      if (looked.read && !named) await backgroundChallenge(tabId, 'submission_outcome_unknown', looked.after, Date.now(), false, 0, looked.missing, await clickMoment(tabId, pressAt));
      return;
    }
    if (word === 'form' && !named) await settleUnsent(tabId, gate, pressAt);
  }
  // A128: the AI said the form is still there, the page never changed, and nothing left it: it was not sent. Asked only at the end of the long look: a request still under way is not in the page's list yet.
  async function settleUnsent(tabId, gate, pressAt) {
    const {[`submit:${tabId}`]: submit} = await sessionGet(`submit:${tabId}`), {left, statuses} = await trafficSince(tabId, pressAt, submit?.clickedAt);   // from the click in the page: this worker may have heard of it much later
    decide('submitted?', 'what left the page by the end of the look', {host: gate.host, path: gate.path, left, statuses: statuses.join(' ')});
    if (left === 'none' && submit?.at === pressAt) await backgroundChallenge(tabId, 'submission_outcome_unknown', 'unsent', Date.now());
  }
  // Why (A148, owner, 22 Dec 2026, live on 0.9.87: the card said "Sending your application" for 3 minutes over a check the site had opened): a check standing over the page after the press is told to the app at once, with the check's own
  // reason, so the card, the row and the notice ask the person for it. The press stays the one attempt: nothing here presses, and its result is still followed.
  function tellCheck(tabId, pressAt) {
    if (checkSaid.get(tabId) === pressAt) return;
    checkSaid.set(tabId, pressAt);
    backgroundChallenge(tabId, 'captcha_runtime').catch(error => decide('submitted', `the check could not be told to the app: ${error.message}`, {}));   // words-ok: our own hand-off reason id
  }
  // The press's watch ended: nothing of it stays, also the check it told (review on #5166).
  function watchEnded(tabId, pressAt) {
    if (watching.get(tabId) === pressAt) watching.delete(tabId);
    if (checkSaid.get(tabId) === pressAt) checkSaid.delete(tabId);
  }
  // Whether this read ends the watch: confirmed, or the site said what is missing (told now, not when the watch ends). A last read that says neither is handed over and the watch runs out.
  async function settledBy(tabId, {done, after, missing}, {reading, gate, pressAt, calls}) {
    if (done) return true;
    const named = missing?.length > 0;
    if (named || calls >= ASK_LIMIT) await handOver(tabId, after, reading, gate, pressAt, named, missing);
    return named;
  }
  // One watch per tab. Samples the page until it changes and settles, or the wait runs out. A second sample
  // is allowed when the first read was a loading state rather than the outcome.
  async function watchSubmission(tabId) {
    const key = `submit:${tabId}`;
    let {[key]: submit, [`judged:${tabId}`]: judged} = await sessionGet([key, `judged:${tabId}`]);
    if (!submit?.at || judged === submit.at || submit.closed) return;
    if (watching.get(tabId) === submit.at) return;
    const pressAt = submit.at;
    watching.set(tabId, pressAt);
    try {
      const armedKey = `armed:${tabId}`;
      let last = submit.fingerprint;
      let stableSince = Date.now();
      let calls = submit.calls || 0, word = '', failed = false;   // word: the last read's word for the page (form, moved or '' = unknown)
      let since = submit.heldAt || pressAt, deadline = since + SUBMIT_WAIT_MS;   // since: the start of the 20 s the outcome has, started again while a check is open
      // Sleep only until the deadline, then take that sample. A sample a few milliseconds later would be
      // "too old" and would skip both the read and the "page unchanged" line.
      while (calls < ASK_LIMIT && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, Math.min(1000, deadline - Date.now())));
        const fresh = await sessionGet([key, `judged:${tabId}`]);
        submit = fresh[key];
        if (submit?.at !== pressAt || fresh[`judged:${tabId}`] === pressAt) return; // a newer press, or already marked
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (!tab?.url || !/^https:/.test(tab.url)) return;
        const {[armedKey]: armed} = await sessionGet(armedKey);
        if (!tabArmed({url: tab.url, armed})) return;
        const reading = await readAfterPress(tabId, pressAt);
        const after = pageFingerprint(reading || {});
        if (after !== last) { last = after; stableSince = Date.now(); }
        ({submit, since} = await holdForCheck(tabId, {submit, url: tab.url, print: after, waiting: () => { logOnce(tabId, 'submit, a check stands over the page: waiting for it', {}); tellCheck(tabId, pressAt); }, read: () => askAboutOutcome(tabId, tab, reading, {why: 'held', host: new URL(tab.url).hostname}, pressAt)})); deadline = since + SUBMIT_WAIT_MS;
        const now = Math.min(Date.now(), deadline);
        const gate = submissionOutcome({
          at: since, now, from: submit.url, to: tab.url, before: submit.fingerprint, after, stableFor: now - stableSince,
        });
        if (gate.why === 'unchanged') { await settleUnchanged(tabId, tab, reading, gate, {key, submit, pressAt, calls, word, failed}); return; }
        // A blank document mid-navigation is not the outcome. Wait for content, unless this is the last sample.
        const blank = !reading || (!reading.title && !reading.text && !(reading.headings || []).length);
        if (!gate.ask || (blank && now < deadline)) continue;
        calls += 1;
        submit = {...submit, fingerprint: after, calls, ...(calls >= ASK_LIMIT ? {closed: true} : {})};
        const result = await askStill(key, submit, () => askAboutOutcome(tabId, tab, reading, gate, pressAt));
        word = result.after;
        failed = result.read === false;
        if (await settledBy(tabId, result, {reading, gate, pressAt, calls})) {
          const latest = await sessionGet(key);
          if (latest[key]?.at === pressAt) await chrome.storage.session.set({[key]: {...latest[key], closed: true}});
          return;
        }
        stableSince = Date.now();
      }
    } finally {
      await handBack(tabId, pressAt);
      watchEnded(tabId, pressAt);
    }
  }
  async function onTabSettled(tabId, tab) {
    if (!tab?.url || !/^https:/.test(tab.url)) return;
    const armedKey = `armed:${tabId}`;
    const stored = await sessionGet([KEY.job(tabId), `submit:${tabId}`, `judged:${tabId}`, armedKey]);
    if (!tabArmed({url: tab.url, armed: stored[armedKey]})) return;
    const submit = stored[`submit:${tabId}`];
    if (submit?.automation && (await backgroundContext(tabId))?.manual) return;
    if (submit?.at && !submit.closed && stored[`judged:${tabId}`] !== submit.at && Date.now() - submit.at < SUBMIT_WAIT_MS) {
      watchSubmission(tabId);
      return;
    }
    const job = stored[KEY.job(tabId)];
    // The watch gave up on a page that did not change in time, then the site's confirmation page arrived: read it now.
    const page = confirmationOf(tab.url);
    if (page && submit?.at && stored[`judged:${tabId}`] !== submit.at && Date.now() - submit.at < LATE_CONFIRMATION_MS && forJob(tab.url, job)) {
      const gate = {host: page.host, path: page.path, why: 'late confirmation'};
      const result = await askAboutOutcome(tabId, tab, await readAfterPress(tabId, submit.at), gate, submit.at);
      if (result.done) await keep(`submit:${tabId}`, {...submit, closed: true});
      return;
    }
    const miss = missedConfirmation({url: tab.url, job});
    if (miss) logOnce(tabId, miss.text, miss.fields);
    else if (!submit?.at && job && confirmationOf(tab.url)) logOnce(tabId, 'no submit press before this page: not marked', {host: confirmationOf(tab.url).host, path: confirmationOf(tab.url).path});
  }
  setBackgroundWatcher(watchSubmission);
  return {watchSubmission, onTabSettled};
}
