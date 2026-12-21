// The person's Submit in their own browser, told to the app: that it was pressed, and what settles it. No automatic send follows a press that may have arrived (desktop/lib/background-apply-store.js
// openPress), so only the page's own proof settles one: it refused the press (panel-learn.js refusal), or the same application goes on at its next step (goesOn). The hidden browser's own tabs keep their
// path (its watcher, submission_outcome_unknown). Guards: desktop/integration/extension/person-press-told.test.mjs, app-core/test/person-press.test.js.
import {onAccountPage, roleOf} from './account.js';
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

async function told(tab, press, send) {
  if (!Number.isFinite(press) || await backgroundContext(tab.id)) return;
  await send(await settings(), await identityOf(tab));
}
/** Tells the app the person pressed Submit in `tab` at `press`. Rejects when the app cannot be reached. */
export const tellPressed = (tab, press) => told(tab, press, (config, id) => apiFor(tab.id, config, '/extension/event', {method: 'POST', body: JSON.stringify({type: 'submit-pressed', press, url: id.url, job: id.job, session: id.session, boot: id.boot})}));
/** Tells the app that press sent nothing (`why`: 'refused' by the page, or 'next-step'). Rejects when the app cannot be reached. */
export const tellSettled = (tab, press, why) => told(tab, press, (config, id) => apiFor(tab.id, config, '/extension/event', {method: 'POST', body: JSON.stringify({type: 'submit-refused', press, why, url: id.url, job: id.job, session: id.session, boot: id.boot})}));

/**
 * Whether the page a press led to is the same application's next step, so nothing was sent yet: the AI read it as no confirmation and saw no robot check (`verdict`, /extension/confirmation), and it is the
 * application's form (`role`, the page-kind AI) with fields to fill. Anything unknown is no proof. Why (Codex review on #5044): Continue on a form of several steps is a submit press too, and held the job for good.
 */
export const goesOn = (verdict, inputs, role) => !!verdict && !verdict.error && verdict.confirmation === false && verdict.botCheck === false && inputs > 0 && role === 'form';

const ROLE_TRIES = 10, ROLE_EVERY_MS = 2000;   // a new page is read a few seconds after it loads
/** After a press of the person's whose page was judged no confirmation: settles it once the page shows the application goes on. `submit` is the tab's stored press ({press}). Never throws. */
export async function settleNextStep(tab, submit, verdict, inputs, {role = roleOf, tell = tellSettled, wait = ms => new Promise(resolve => setTimeout(resolve, ms))} = {}) {
  if (!goesOn(verdict, inputs, 'form')) return false;
  for (let i = 0; i < ROLE_TRIES; i++) {
    const seen = await role(tab.id, tab.url);
    if (seen) return goesOn(verdict, inputs, seen) && tell(tab, submit?.press, 'next-step').then(() => true, () => false);
    await wait(ROLE_EVERY_MS);
  }
  return false;
}

/** The page's refusal of the person's Submit (panel-learn.js refusal): that press no longer holds the automatic send. Never from a sign-in or sign-up page. */
export function pressRefusedMessages(message, sender, reply) {
  if (message?.type !== 'submitRefused' || !sender.tab) return undefined;
  onAccountPage(sender.tab, message.account, message.url).then(account => (account ? null : tellSettled(sender.tab, message.press, 'refused')))
    .catch(error => decide('submitted', `the app did not hear that the page refused the press: ${error.message}`, {}));
  reply({ok: true});
  return false;
}
