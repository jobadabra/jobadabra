// The person's Submit in their own browser, told to the app: that it was pressed, and what settles it. No automatic send follows a press that may have arrived (desktop/lib/background-apply-store.js
// openPress), so only the page's own refusal settles one (panel-learn.js refusal). The hidden browser's own tabs keep their
// path for the press itself (its watcher, submission_outcome_unknown); a refusal there is told too, since the app holds a click in its live view (desktop/lib/page-press.js). Guards: desktop/integration/extension/person-press-told.test.mjs, app-core/test/person-press.test.js.
import {onAccountPage} from './account.js';
import {backgroundContext} from './background-apply.js';
import {apiFor, settings} from './flow.js';
import {decide} from './log.js';
import {identityOf} from './tab-identity.js';

const ONE_PRESS_MS = 1000;   // a button's click and its form's submit event are one press, kept by its first moment (the app counts the same second)
const first = new Map();   // tab id -> the first moment of its last press
/** The moment that names this press: the first of the events it made. Called as the message comes, so two of them never race. */
export function firstPress(tabId, press) {
  const before = first.get(tabId), name = before <= press && press - before < ONE_PRESS_MS ? before : press;
  first.set(tabId, name);
  return name;
}

/** The moment the page's own click had, for the press the worker heard at `pressAt` (messages-learning.js keeps both): the app noted it by the click. */
export async function clickMoment(tabId, pressAt) {
  const key = `submit:${tabId}`, {[key]: submit} = await chrome.storage.session.get(key).catch(() => ({}));
  return submit?.at === pressAt && submit.clickedAt || pressAt;
}

async function told(tab, press, send, {hidden = false} = {}) {
  if (!Number.isFinite(press) || (!hidden && await backgroundContext(tab.id))) return;
  await send(await settings(), await identityOf(tab));
}
/** Tells the app the person pressed Submit in `tab` at `press`. Rejects when the app cannot be reached. */
export const tellPressed = (tab, press) => told(tab, press, (config, id) => apiFor(tab.id, config, '/extension/event', {method: 'POST', body: JSON.stringify({type: 'submit-pressed', press, url: id.url, job: id.job, session: id.session, boot: id.boot})}));
/** Tells the app the page refused that press, so it sent nothing. Rejects when the app cannot be reached. */
export const tellRefused = (tab, press) => told(tab, press, (config, id) => apiFor(tab.id, config, '/extension/event', {method: 'POST', body: JSON.stringify({type: 'submit-refused', press, url: id.url, job: id.job, session: id.session, boot: id.boot})}), {hidden: true});

// Why no other proof settles a press (21 Dec 2026, coordinator 27 on #5044, both shown with the real extension): "no confirmation read, and a form with fields to fill" was tried for a Continue on a form of
// several steps, and it also fits a sent application whose form comes back empty, or that is followed by a survey or a talent pool. A wrong hold ends in one question, "did it go?"; a wrong lift sends twice.

/** The page's refusal of the person's Submit (panel-learn.js refusal): that press no longer holds the automatic send. Never from a sign-in or sign-up page. */
export function pressRefusedMessages(message, sender, reply) {
  if (message?.type !== 'submitRefused' || !sender.tab) return undefined;
  if (message.quick) decide('submitted', 'the page refused a second press made a moment after the first', {});   // #5066: such a press used to go unchecked
  onAccountPage(sender.tab, message.account, message.url).then(account => (account ? null : tellRefused(sender.tab, message.press)))
    .catch(error => decide('submitted', `the app did not hear that the page refused the press: ${error.message}`, {}));
  reply({ok: true});
  return false;
}
