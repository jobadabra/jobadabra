// "Fill it again" for a background application whose filled form page is gone (the app restarted, the hidden browser closed it): the same job, filled again to wait for the person's Submit.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; asked via AskUserQuestion: "Save + Restore (Recommended)"):
// a closed form goes on in its own session, with its kept answers, or from the saved ones when nothing was kept (lib/continue-application.js; owner, 21 Dec 2026: "We never want to reset a sessions").
// Invariant: Fill it again presses nothing itself. The job keeps its own mode (owner, 19 Dec 2026, via coordinator 27, "Yes, as written": "Fill it again keeps the job's mode unless its max is
// background"): a Full automation item is queued again in Full automation with ITS OWN confirmation stamp, never Settings', and any press still goes through the one Submit gate. It goes
// Background ('fill': waits at Ready for the person's Submit) when its form showed a captcha or bot check (the held reason), or when it has no stamp: a refill never sends without one.
// This replaces the 18 Dec rule (every refill in Background). A job whose Submit was pressed without a confirmation is refused before anything changes. Guard: test/unit/main/fill-again.test.js.
import {pressedUnsure, wasReady} from '../renderer/ready-groups.js';
import {NOTICES} from './background-apply-words.js';
import {continueApplication} from './continue-application.js';
import {LINKEDIN_NOTICES} from './easy-apply-batch.js';
import {refillMode} from './refill-mode.js';
import {isUnreadable, UNREADABLE_WORDS} from './run-unreadable.js';
import {linkedinAddress} from './submit-proof.js';
import {sentAtCheck} from './unsure-restore.js';

export {refillMode};

// A331 (seen live in 0.9.112, via coordinator 27): a refusal with no words looked like nothing; each one now says what held it and the one next step. Its kept answers stay.
const SILENT = {
  'browser-silent': "Jobadabra's browser did not answer, so this application could not go on yet. Your answers are kept: press Continue again in a minute.",
  'store-silent': 'Your applications list did not answer, so nothing changed. Your answers are kept: press Continue again in a minute.',
  'not-carried': 'This application could not go on yet. Your answers are kept: press Continue again in a minute.',
};
const UNSURE = 'Submit was already pressed for this application. Check whether it went through, and do not send it again until you know.';
const pressed = new Map();   // session -> its press at work
/**
 * `item`: the Applying list's session ({id, url, title, company, location, workMode, background}). `controller`: the background controller (stopOne, enqueue). `read(url)`: the stored run of the job.
 * `linkedinPaused()`: whether LinkedIn's shared 24 h pause runs: then a LinkedIn job is not opened and stays as it is (coordinator 27, 20 Dec 2026: the pause wins over the press).
 * `told(work)`: runs the press and reports how it ended (lib/open-flow.js), once for a press repeated while it works.
 * A second press while the first is at work gets the first one's answer. -> enqueue's answer ({ok, sessions, message} or {ok: false, error}).
 */
export function fillAgain(item, parts) {
  if (!pressed.has(item?.id)) pressed.set(item?.id, (parts.told || (work => work()))(() => start(item, parts).catch(error => { if (isUnreadable(error)) return CANNOT; throw error; })).finally(() => pressed.delete(item?.id)));
  return pressed.get(item?.id);
}
const CANNOT = {ok: false, code: 'run-unreadable', error: UNREADABLE_WORDS};
const nothing = error => { if (isUnreadable(error)) throw error; return null; };   // a run that cannot be read is not "none"
/** Why a run is not filled again: its Submit may have been pressed, or its mode cannot be read. null when it may be. */
const refusal = kept => (kept?.mode && !pressedUnsure(kept) ? null : {ok: false, ...(kept?.mode ? {code: 'sent-unsure', error: UNSURE} : {code: 'not-read', error: 'This application\'s mode could not be read. Apply to it again from Jobs.'})});
async function start(item, {controller, read, linkedinPaused = () => false, log = () => {}, noteStuck = () => {}, clearStuck = () => {}}) {
  if (!item?.background) return {ok: false, code: 'no-session', error: 'This session is no longer in the list.'};
  if (linkedinAddress(item.url) && linkedinPaused()) return {ok: false, code: 'linkedin-paused', error: LINKEDIN_NOTICES.linkedin_paused};
  // The run as the app last wrote it: enough to go on under the same id, whose one store read is carryOn's own, copy or no copy. Anything else asks the store first (fa, 21 Dec 2026): memory may be older after "It was not
  // sent" or another computer's write, and a refusal or a fresh start must not rest on it. Why (A60, seen live, 21 Dec 2026): this read alone was 2 of 9 store calls in a row, ~21 s from the press to the form.
  const known = controller.heldParts?.lastRun?.(item.id), quick = known?.session === item.id && controller.heldParts.store.mayCarryOn(known);
  const kept = quick ? known : await read(item.url).catch(nothing), refused = refusal(kept);
  if (refused) return refused;
  if (await askedIfSent(item, kept, controller)) return {ok: false, code: 'sent-unsure', error: UNSURE};
  const refill = refillMode(kept);
  const fresh = async () => {
    const now = quick ? await read(item.url).catch(nothing) : kept;
    return refusal(now) || fillFresh(item, {kept: now, refill: refillMode(now), controller, read});
  };
  let result = await continueApplication(item, {kept, refill, controller, fresh});
  // A331: a browser that did not answer is woken once by the controller's own health check (one browser; two misses restart it and bring every held form back), then asked again.
  if (result?.code === 'browser-silent' && controller.heldParts?.health) { await controller.heldParts.health().catch(() => null); result = await continueApplication(item, {kept, refill, controller, fresh}); }
  log('apply', 'background application filled again by the person', {session: item.id, how: result?.how || '', was: kept.mode, mode: result?.mode || refill.mode, capped: result?.capped || '', ok: !!result?.ok, next: result?.sessions?.[0] || '', ...(result?.ok ? {} : {code: result?.code || (result?.busy ? 'busy' : 'other'), why: String(result?.why || '').slice(0, 80)})});
  if (result?.ok) { if (item.stuck === 'browser') clearStuck(item.id); return result; }
  if (result?.code === 'browser-silent') noteStuck(item.id, 'browser');   // the row keeps it after the toast (journey stuck 'browser')
  return SILENT[result?.code] ? {...result, error: result.error || SILENT[result.code]} : result;
  return result;
}

// A run its site stopped after the Send, whose page is gone while the app went on: it asks "Was it sent?" from now on. A page still open, or a browser that does not answer, changes nothing. -> whether it asks now.
async function askedIfSent(item, kept, controller) {
  const {store, browser, cache} = controller.heldParts || {};
  if (!store || !browser || !sentAtCheck(kept)) return false;
  const pages = await browser().sessionsWithPage([item.id]).catch(() => null);
  if (!pages || pages.has(item.id)) return false;
  const state = await store.interrupted(item.url, item.id, {pageGone: true}).catch(nothing);
  if (state) cache(item, state);
  return !!state;
}

// A new run from the job's own address: only when the store may not carry the old one on (lib/continue-application.js). -> enqueue's answer with {mode, capped}.
async function fillFresh(item, {kept, refill, controller, read}) {
  // A form still held (a closed page that came back, or a stop that did not land yet) is handed to the person first, so the store lets a new run start; nothing is pressed.
  await controller.stopOne(item.id, 'refill').catch(() => null);
  // Why (coordinator 27, 18 Dec 2026, live): one the check already handed over (a question left) is not stopped again, and it kept answering as the live run: nothing started and nothing was said. It ends here.
  await controller.endHandoff?.(item.id).catch(() => null);
  const job = {url: item.url, title: item.title || '', company: item.company || '', location: item.location || '', workMode: item.workMode || ''};
  const {mode, capped: known} = refill;
  const batch = mode === 'auto' ? {chosenAt: kept.chosenAt || '', autoConfirmedAt: kept.autoConfirmedAt, linkedinConfirmedAt: kept.linkedinConfirmedAt || ''} : {chosenAt: kept.chosenAt || ''};
  // Why (owner, 21 Dec 2026: "IN ready to send should be only the button "Send""; before, 18 Dec, every form from there kept its place): one from Ready to send with nothing left for the
  // person (ready-groups.js wasReady) carries its readyToSendAt into the new run and stays there; one with a question open is ready again only once its own check says so.
  const result = await controller.enqueue([job], mode, batch, {allowIneligible: kept.allowIneligible === true, ...(wasReady(kept) ? {readyToSendAt: kept.readyToSendAt} : {})});
  // The store lowers a Full automation refill whose limit is only on the job's check (lib/background-apply-store.js queue): the run it saved says the mode, so the person is told.
  const run = result?.ok && mode === 'auto' ? await read(item.url).catch(() => null) : null, capped = known || (run?.mode === 'fill' ? 'limit' : '');
  if (result?.ok) return {...result, mode: run?.mode || mode, capped};
  // Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): a refusal said "This job already has an application session", a dead end. It says what holds the job and what to do: a captcha still
  // open on its page in its own words, any other hold as the batch reads it (lib/background-apply-words.js HELD).
  const held = kept.reason === 'captcha_runtime' ? NOTICES.captcha_runtime : result?.outcomes?.find(one => one.status === 'busy')?.reason;   // words-ok: our own hand-off reason id
  return held ? {...result, error: held} : result;
}
