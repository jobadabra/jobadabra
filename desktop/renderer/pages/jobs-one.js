// The two items of a job's ⋯ menu that run this one job on our servers (lib/ready-handlers.js cloudOne): fill only, or fill and send. Shown only on the owner's install, and the second only after one filled
// form was looked at. Never for a job with an open application: nothing already answered is replaced. Guard: test/unit/renderer/jobs-one.test.js.
import {t} from '../../i18n/index.js';
import '../../i18n/screens-pages.js';
import {agreeFirst} from '../cloud-consent-ask.js';

let state = {one: false, send: false};

/** Asks the app what this install is offered; calls `changed` when it is not what the list was drawn with. */
export async function refreshOne(changed = () => {}) {
  const got = await window.pilot.cloudOneState?.().catch(() => null);
  if (!got?.ok) return;
  const next = {one: got.one === true, send: got.send === true};
  if (next.one === state.one && next.send === state.send) return;
  state = next;
  changed();
}

// The app's own codes, in words. Any other code shows the title alone: a code is never shown (A268, 23 Dec 2026: the person read "consent").
const WHY = {busy: 'oneBusy', 'not-ready': 'oneNotReady'};
const whyNot = done => done?.error || (WHY[done?.code] ? t(`pagesCloudConsent.${WHY[done.code]}`) : '');

/** The menu items for `job` (`open`: it has an application already). `ask(question, yes, options)`, `failed(body, target)`, `after()` and `during(work)` (a note on the row until `work` ends) come from the list. */
export function oneItems(job, {open, ask, failed, after, during = work => work(), agree = agreeFirst}) {
  if (!state.one || open || !job.url || !job.kit || job.status === 'applied') return [];
  const words = {role: job.title, company: job.company};
  const item = (send, icon, label, question, yes) => ({icon, label: t(label), run: async () => {
    if (!await ask(t(question, words), t(yes), {danger: send})) return;
    const press = () => during(() => window.pilot.cloudOne({url: job.url, send}).catch(error => ({ok: false, error: error.message})));   // about 30 s: the application is prepared first (seen live, 23 Dec 2026, with nothing on the screen)
    let done = await press();
    if (done?.code === 'consent') {
      if (!(await window.pilot.hostedState().catch(() => null))?.on) { failed('', {card: 'hosted'}); return; }   // Always on is off: a yes alone would change nothing, and its card is where it turns on
      const yes = await agree();
      if (!yes) return;   // "Keep search only": nothing is sent, and that is no error
      done = yes.ok ? await press() : yes;
    }
    if (done?.ok || done?.code === 'no-answer') await after(); else failed(whyNot(done));   // no answer: they may have it, and its card shows it until they say
  }});
  return [item(false, 'cloud-fill', 'pagesCloudConsent.oneFill', 'pagesCloudConsent.oneFillAsk', 'pagesCloudConsent.oneFillYes'),
    ...(state.send ? [item(true, 'cloud-send', 'pagesCloudConsent.oneSend', 'pagesCloudConsent.oneSendAsk', 'pagesCloudConsent.oneSendYes')] : [])];
}
