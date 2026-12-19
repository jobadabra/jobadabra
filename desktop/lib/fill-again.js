// "Fill it again" for a background application whose filled form page is gone (the app restarted, the hidden browser closed it): the same job, filled again to wait for the person's Submit.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; asked via AskUserQuestion: "Save + Restore (Recommended)"):
// reopening a form kept across a restart by itself is PR #4853 (not merged yet). Until then this button is the way on for every closed form; after it, for one with nothing kept.
// Invariant: nothing is pressed, here or after. The job is queued again in Background automation ('fill'), whatever its mode was, so its form is filled and waits at Ready for the person's own
// Submit: no countdown, no press, no Full automation stamp carried. Owner, 18 Dec 2026, via coordinator 27: a Full automation job filled again "stops at Ready for the person's Submit and never sends
// by itself", the rule #4853 gives a restored job. A job whose Submit was pressed without a confirmation is refused before anything changes. Guard: test/unit/main/fill-again.test.js.
import {pressedUnsure} from '../renderer/ready-groups.js';

const UNSURE = 'Submit was already pressed for this application. Check whether it went through, and do not send it again until you know.';

/**
 * `item`: the Applying list's session ({id, url, title, company, location, workMode, background}). `controller`: the background controller (stopOne, enqueue). `read(url)`: the stored run of the job.
 * -> enqueue's answer ({ok, sessions, message} or {ok: false, error}).
 */
export async function fillAgain(item, {controller, read, log = () => {}}) {
  if (!item?.background) return {ok: false, error: 'This session is no longer in the list.'};
  if (pressedUnsure(item.background)) return {ok: false, error: UNSURE};
  const kept = await read(item.url).catch(() => null);
  if (!kept?.mode || pressedUnsure(kept)) return {ok: false, error: kept?.mode ? UNSURE : 'This application\'s mode could not be read. Apply to it again from Jobs.'};
  // A form still held (a closed page that came back, or a stop that did not land yet) is handed to the person first, so the store lets a new run start; nothing is pressed.
  await controller.stopOne(item.id, 'refill').catch(() => null);
  // Why (coordinator 27, 18 Dec 2026, live): one the check already handed over (a question left) is not stopped again, and it kept answering as the live run: nothing started and nothing was said. It ends here.
  await controller.endHandoff?.(item.id).catch(() => null);
  const job = {url: item.url, title: item.title || '', company: item.company || '', location: item.location || '', workMode: item.workMode || ''};
  // Why (owner, 18 Dec 2026, via coordinator 27, "Only forward"): a form from Ready to send filled again (Continue filling) stays in Ready to send: the new run carries its stamp.
  const result = await controller.enqueue([job], 'fill', {chosenAt: kept.chosenAt || ''}, {allowIneligible: kept.allowIneligible === true, ...(kept.readyToSendAt ? {readyToSendAt: kept.readyToSendAt} : {})});
  log('apply', 'background application filled again by the person', {session: item.id, was: kept.mode, ok: !!result?.ok, next: result?.sessions?.[0] || ''});
  return result;
}
