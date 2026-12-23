// The two items of a job's ⋯ menu that run this one job on our servers (lib/ready-handlers.js cloudOne): fill only, or fill and send. Shown only on the owner's install, and the second only after one filled
// form was looked at. Never for a job with an open application: nothing already answered is replaced. Guard: test/unit/renderer/jobs-one.test.js.
import {t} from '../../i18n/index.js';
import '../../i18n/screens-pages.js';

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

/** The menu items for `job` (`open`: it has an application already). `ask(question, yes, options)`, `failed(body)` and `after()` come from the list. */
export function oneItems(job, {open, ask, failed, after}) {
  if (!state.one || open || !job.url || !job.kit || job.status === 'applied') return [];
  const words = {role: job.title, company: job.company};
  const item = (send, icon, label, question, yes) => ({icon, label: t(label), run: async () => {
    if (!await ask(t(question, words), t(yes), {danger: send})) return;
    const done = await window.pilot.cloudOne({url: job.url, send}).catch(error => ({ok: false, error: error.message}));
    if (done?.ok) await after(); else failed(done?.error || done?.code || '');
  }});
  return [item(false, 'cloud-fill', 'pagesCloudConsent.oneFill', 'pagesCloudConsent.oneFillAsk', 'pagesCloudConsent.oneFillYes'),
    ...(state.send ? [item(true, 'cloud-send', 'pagesCloudConsent.oneSend', 'pagesCloudConsent.oneSendAsk', 'pagesCloudConsent.oneSendYes')] : [])];
}
