// "Fill it again" for a background application whose filled form page is gone (the app restarted, the hidden browser closed it): the same job, filled again to wait for the person's Submit.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; asked via AskUserQuestion: "Save + Restore (Recommended)"):
// reopening a form kept across a restart by itself is PR #4853 (not merged yet). Until then this button is the way on for every closed form; after it, for one with nothing kept.
// Invariant: Fill it again presses nothing itself. The job keeps its own mode (owner, 19 Dec 2026, via coordinator 27, "Yes, as written": "Fill it again keeps the job's mode unless its max is
// background"): a Full automation item is queued again in Full automation with ITS OWN confirmation stamp, never Settings', and any press still goes through the one Submit gate. It goes
// Background ('fill': waits at Ready for the person's Submit) when its form showed a captcha or bot check (the held reason), or when it has no stamp: a refill never sends without one.
// This replaces the 18 Dec rule (every refill in Background). A job whose Submit was pressed without a confirmation is refused before anything changes. Guard: test/unit/main/fill-again.test.js.
import {pressedUnsure} from '../renderer/ready-groups.js';
import {NOTICES} from './background-apply-words.js';

const UNSURE = 'Submit was already pressed for this application. Check whether it went through, and do not send it again until you know.';
// The held reasons that cap a job at Background: its form asked a captcha or a bot check (lib/background-apply-store.js, the form judge's botCheck).
const CAPPED = new Set(['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']);   // words-ok: our own hand-off reason ids
/** Pure: the mode a job is filled again in, and why it is Background when it was Full automation: {mode, capped: '' | 'captcha' | 'unconfirmed'}. */
export function refillMode(kept) {
  if (kept?.mode !== 'auto') return {mode: 'fill', capped: ''};
  if (CAPPED.has(kept.reason)) return {mode: 'fill', capped: 'captcha'};
  if (!kept.autoConfirmedAt) return {mode: 'fill', capped: 'unconfirmed'};
  return {mode: 'auto', capped: ''};
}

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
  await controller.stopOne(item.id).catch(() => null);
  // Why (coordinator 27, 18 Dec 2026, live): one the check already handed over (a question left) is not stopped again, and it kept answering as the live run: nothing started and nothing was said. It ends here.
  await controller.endHandoff?.(item.id).catch(() => null);
  const job = {url: item.url, title: item.title || '', company: item.company || '', location: item.location || '', workMode: item.workMode || ''};
  const {mode, capped} = refillMode(kept);
  const batch = mode === 'auto' ? {chosenAt: kept.chosenAt || '', autoConfirmedAt: kept.autoConfirmedAt, linkedinConfirmedAt: kept.linkedinConfirmedAt || ''} : {chosenAt: kept.chosenAt || ''};
  // Why (owner, 18 Dec 2026, via coordinator 27, "Only forward"): a form from Ready to send filled again (Continue filling) stays in Ready to send: the new run carries its readyToSendAt, in the job's own mode since 19 Dec.
  const result = await controller.enqueue([job], mode, batch, {allowIneligible: kept.allowIneligible === true, ...(kept.readyToSendAt ? {readyToSendAt: kept.readyToSendAt} : {})});
  log('apply', 'background application filled again by the person', {session: item.id, was: kept.mode, mode, capped, ok: !!result?.ok, next: result?.sessions?.[0] || ''});
  if (result?.ok) return {...result, capped};
  // Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): a refusal said "This job already has an application session", a dead end. It says what holds the job and what to do: a captcha still
  // open on its page in its own words, any other hold as the batch reads it (lib/background-apply-words.js HELD).
  const held = kept.reason === 'captcha_runtime' ? NOTICES.captcha_runtime : result?.outcomes?.find(one => one.status === 'busy')?.reason;   // words-ok: our own hand-off reason id
  return held ? {...result, error: held} : result;
}
