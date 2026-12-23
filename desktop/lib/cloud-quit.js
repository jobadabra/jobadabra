// Which applications our servers go on with when the app is quit (the hand-over itself: lib/cloud-auto.js), so the quit pop-up says "on our servers" only where it is true (lib/lifecycle.js askQuit).
// Owner, 23 Dec 2026 (A265): "if user quits, but has always on, we should just inform that his work is still continuing on the server"; it replaces the three-button question of 10 Nov 2026 with the same choices.
// Invariants: a job is promised only when this computer may send it (`goingOn`) AND the site said, at this quit, that it takes them from this install (`serversTake`); no answer is a no, and a quit that promised nothing hands nothing over.
// Guard: test/unit/main/cloud-quit.test.js.
import {createPlan} from './plan.js';
import {state as hostedSearch} from './hosted-search.js';
import {consentState} from './cloud-consent-site.js';
import {cloudYes} from './cloud-consent.js';
import {realInstall} from './cloud-on.js';
import {keptFormsFor} from './kept-forms.js';

const BEFORE_PRESS = new Set(['queued', 'preflight', 'filling', 'ready_for_review', 'waiting_to_submit']);
const ASK_MS = 800;   // the pop-up waits no longer for the site's word (lib/quit-popup-handlers.js draws within 2 s)

/** The sessions this computer may hand to our servers at a quit: Full automation before its press, no file chosen by hand (lib/background-apply-cloud.js ownFile), a Pro install with Always on on our servers and the person's stored yes,
 *  not held to jobs named one by one (settings.cloudOnly), and today's one cloud night not started. */
export function goingOn(storage, sessions, {real = realInstall, ownFile = (url, id) => keptFormsFor(storage).files.own(url, id)} = {}) {
  if (!storage || !real()) return [];
  const {cloudOnly, cloudAuto: night, cloud} = storage.settings();
  if (cloudOnly || cloud?.repo || !hostedSearch(storage).on || !cloudYes(storage) || createPlan(storage).state().plan !== 'pro') return [];
  if (night?.started && night.night === new Date().toISOString().slice(0, 10)) return [];
  return sessions.filter(session => session.background?.mode === 'auto' && BEFORE_PRESS.has(session.background?.state) && !ownFile(session.url, session.id));
}

/** Asks the site whether it takes Full automation applications from this install now. Never throws; a late, missing or unclear answer is false. */
export async function serversTake(storage, {ask = consentState, ms = ASK_MS} = {}) {
  let timer;
  const said = await Promise.race([Promise.resolve().then(() => ask(storage)).catch(() => null), new Promise(resolve => { timer = setTimeout(resolve, ms, null); })]).finally(() => clearTimeout(timer));
  return !!said && said.open === true && said.auto === true && said.agreed === true && !said.refused && !storage.settings().cloudOnly;
}
