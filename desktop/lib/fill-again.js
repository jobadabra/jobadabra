// "Fill it again" for a background application whose filled form page is gone (the app restarted, the hidden browser closed it): the same job, filled again to wait for the person's Submit.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; asked via AskUserQuestion: "Save + Restore (Recommended)"):
// a form kept on disk goes on in its own session with its answers (lib/continue-application.js, since 20 Dec 2026); one with nothing kept is filled from the start in a new session.
// Invariant: Fill it again presses nothing itself. The job keeps its own mode (owner, 19 Dec 2026, via coordinator 27, "Yes, as written": "Fill it again keeps the job's mode unless its max is
// background"): a Full automation item is queued again in Full automation with ITS OWN confirmation stamp, never Settings', and any press still goes through the one Submit gate. It goes
// Background ('fill': waits at Ready for the person's Submit) when its form showed a captcha or bot check (the held reason), or when it has no stamp: a refill never sends without one.
// This replaces the 18 Dec rule (every refill in Background). A job whose Submit was pressed without a confirmation is refused before anything changes. Guard: test/unit/main/fill-again.test.js.
import {pressedUnsure} from '../renderer/ready-groups.js';
import {BACKGROUND, maxOfReason} from '../renderer/max-automation.js';
import {NOTICES} from './background-apply-words.js';
import {continueApplication} from './continue-application.js';
import {LINKEDIN_NOTICES} from './easy-apply-batch.js';
import {linkedinAddress} from './submit-proof.js';

const UNSURE = 'Submit was already pressed for this application. Check whether it went through, and do not send it again until you know.';
// The judge's bot check has no limit of its own in the store, so its held reason is read here; a captcha or a sign-in wall is the job's own limit (renderer/max-automation.js).
const BOT_CHECK = 'bot_check_unknown';   // words-ok: our own hand-off reason id
const asksCheck = reason => String(reason || '').startsWith('captcha_') || reason === BOT_CHECK;   // words-ok: our own hand-off reason ids, not page knowledge
/**
 * Pure: the mode a job is filled again in, and why it is Background when it was Full automation: {mode, capped: '' | 'captcha' | 'limit' | 'unconfirmed'}.
 * 'captcha': its form asked a captcha or a bot check; 'limit': the job is kept at Background (`maxAutomation`) and the held reason does not say why; 'unconfirmed': no confirmation stamp.
 */
export function refillMode(kept) {
  if (kept?.mode !== 'auto') return {mode: 'fill', capped: ''};
  if (asksCheck(kept.reason)) return {mode: 'fill', capped: 'captcha'};   // words-ok: our own hand-off reason ids, not page knowledge
  if (kept.maxAutomation === BACKGROUND || maxOfReason(kept.reason) === BACKGROUND) return {mode: 'fill', capped: 'limit'};
  if (!kept.autoConfirmedAt) return {mode: 'fill', capped: 'unconfirmed'};
  return {mode: 'auto', capped: ''};
}

const pressed = new Map();   // session -> its press at work
/**
 * `item`: the Applying list's session ({id, url, title, company, location, workMode, background}). `controller`: the background controller (stopOne, enqueue). `read(url)`: the stored run of the job.
 * `linkedinPaused()`: whether LinkedIn's shared 24 h pause runs: then a LinkedIn job is not opened and stays as it is (coordinator 27, 20 Dec 2026: the pause wins over the press).
 * A second press while the first is at work gets the first one's answer. -> enqueue's answer ({ok, sessions, message} or {ok: false, error}).
 */
export function fillAgain(item, parts) {
  if (!pressed.has(item?.id)) pressed.set(item?.id, start(item, parts).finally(() => pressed.delete(item?.id)));
  return pressed.get(item?.id);
}
async function start(item, {controller, read, linkedinPaused = () => false, log = () => {}}) {
  if (!item?.background) return {ok: false, error: 'This session is no longer in the list.'};
  if (pressedUnsure(item.background)) return {ok: false, error: UNSURE};
  if (linkedinAddress(item.url) && linkedinPaused()) return {ok: false, error: LINKEDIN_NOTICES.linkedin_paused};
  const kept = await read(item.url).catch(() => null);
  if (!kept?.mode || pressedUnsure(kept)) return {ok: false, error: kept?.mode ? UNSURE : 'This application\'s mode could not be read. Apply to it again from Jobs.'};
  const refill = refillMode(kept);
  const result = await continueApplication(item, {kept, refill, controller, fresh: () => fillFresh(item, {kept, refill, controller, read})});
  log('apply', 'background application filled again by the person', {session: item.id, how: result?.how || '', was: kept.mode, mode: result?.mode || refill.mode, capped: result?.capped || '', ok: !!result?.ok, next: result?.sessions?.[0] || ''});
  return result;
}

// A new run from the job's own address: only when nothing of the form was kept (lib/continue-application.js). -> enqueue's answer with {mode, capped}.
async function fillFresh(item, {kept, refill, controller, read}) {
  // A form still held (a closed page that came back, or a stop that did not land yet) is handed to the person first, so the store lets a new run start; nothing is pressed.
  await controller.stopOne(item.id, 'refill').catch(() => null);
  // Why (coordinator 27, 18 Dec 2026, live): one the check already handed over (a question left) is not stopped again, and it kept answering as the live run: nothing started and nothing was said. It ends here.
  await controller.endHandoff?.(item.id).catch(() => null);
  const job = {url: item.url, title: item.title || '', company: item.company || '', location: item.location || '', workMode: item.workMode || ''};
  const {mode, capped: known} = refill;
  const batch = mode === 'auto' ? {chosenAt: kept.chosenAt || '', autoConfirmedAt: kept.autoConfirmedAt, linkedinConfirmedAt: kept.linkedinConfirmedAt || ''} : {chosenAt: kept.chosenAt || ''};
  // Why (owner, 18 Dec 2026, via coordinator 27, "Only forward"): a form from Ready to send filled again (Continue filling) stays in Ready to send: the new run carries its readyToSendAt, in the job's own mode since 19 Dec.
  const result = await controller.enqueue([job], mode, batch, {allowIneligible: kept.allowIneligible === true, ...(kept.readyToSendAt ? {readyToSendAt: kept.readyToSendAt} : {})});
  // The store lowers a Full automation refill whose limit is only on the job's check (lib/background-apply-store.js queue): the run it saved says the mode, so the person is told.
  const run = result?.ok && mode === 'auto' ? await read(item.url).catch(() => null) : null, capped = known || (run?.mode === 'fill' ? 'limit' : '');
  if (result?.ok) return {...result, mode: run?.mode || mode, capped};
  // Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): a refusal said "This job already has an application session", a dead end. It says what holds the job and what to do: a captcha still
  // open on its page in its own words, any other hold as the batch reads it (lib/background-apply-words.js HELD).
  const held = kept.reason === 'captcha_runtime' ? NOTICES.captcha_runtime : result?.outcomes?.find(one => one.status === 'busy')?.reason;   // words-ok: our own hand-off reason id
  return held ? {...result, error: held} : result;
}
