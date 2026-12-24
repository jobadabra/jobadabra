// One application goes on under its own id: from what was kept of it (its answers and the person's edits put back), or with nothing kept from the saved answers and the kit.
// Why (owner, 21 Dec 2026, via coordinator 27): "We never want to reset a sessions. We just want to continue/resume until we get it done." A new run starts only for one the store may not carry on (cancelled, no form to reach).
// Why (owner, 20 Dec 2026, via coordinator 27: "we should avoid resetting the session or doing the same work twice... We should only continue from that state if possible"): "Fill it again" ended
// the old run as 'stopped', and that end deleted the kept form (lib/kept-forms-keeper.js settle), so every answer and edit was lost (0.9.74).
// Invariants: nothing is pressed here. A cancelled or pressed run and an applied job never come back; a stopped one only by the person's press (store.carryOn). A page still open is read and closed first, so a
// form never has two tabs. A browser that does not answer changes nothing. A run a restart is bringing back is at work: never ended for a new one. Guard: test/unit/main/continue-application.test.js.
import {lookAgain} from './check-resume.js';

/** A look that got no answer, as continueApplication's refusal: its code and what the browser said (A331). */
const unheard = (page, heard) => ({ok: false, busy: true, code: page === 'silent' ? 'browser-silent' : 'store-silent', why: heard.why || ''});
/** Whether `item`'s tab is 'open', 'gone' or 'silent'; `heard.why`: what the browser said when it did not answer, for the log (A331: the press's line said nothing of it). */
async function lookFor(item, browser, heard) {
  const pages = await browser().sessionsWithPage([item.id]).catch(error => { heard.why = String(error?.message || error).slice(0, 80); return null; });
  return !pages ? 'silent' : pages.has(item.id) ? 'open' : 'gone';
}
/** The tab of `session`: 'gone' (also once it was read into its kept form and closed, when `mayClose`; one that cannot be read is closed only when there is no earlier copy, `hasCopy`, to offer a second try for), 'open', 'silent' (the browser did not answer, or the open page could not be read), or 'ended' (the store no longer lets the run go on: `carries`, asked before anything is closed). */
async function pageOf(item, {browser, keeper, mayClose, hasCopy, carries, heard = {}}) {
  const look = () => lookFor(item, browser, heard);
  const found = await look();
  if (found !== 'open' || !mayClose) return found;
  const may = await carries().catch(() => null);
  if (!may) return may === null ? 'silent' : 'ended';   // a store that does not answer closes nothing
  // What was typed since the last kept step. Why (Codex on #4977, 20 Dec 2026): a read that fails answers null, and closing the tab then lost those edits: the page stays open and the person tries again.
  if (!(await keeper?.snap(item, {byPerson: keeper.editable?.(item) === true})) && hasCopy) return 'silent';
  await browser().closeSession(item.id).catch(() => false);   // judged by the next look
  return look();
}

// Why (coordinator 27, 20 Dec 2026): a second press found the reopened run already queued, ended it and started an empty form in a new session, so the kept answers were lost after all.
/** Whether the job's run is already at work: waiting its turn, opening, or filling on an open page (a fill whose page is gone is not). */
async function atWork(kept, browser) {
  if (kept.manualOverride || !['queued', 'preflight', 'filling'].includes(kept.state)) return false;
  return kept.state !== 'filling' || !!(await browser?.().sessionsWithPage([kept.session]).catch(() => null))?.has(kept.session);
}

/** A run that needs no reopening: already at work, or held at a site's check with its page open (lib/check-resume.js lookAgain). -> continueApplication's answer, or null. */
async function goingOn(item, kept, parts) {
  if (await atWork(kept, parts?.browser)) return {ok: true, how: 'running', sessions: [kept.session || item.id], mode: kept.mode, capped: ''};
  return lookAgain(item, kept, parts);
}

/**
 * `item`: the Applying list's session; `kept`: its stored run; `refill` ({mode, capped}): lib/fill-again.js refillMode. `controller`: heldParts ({store, browser, keeper, reopen}) and canQueue.
 * `fresh()`: a new run, for one the store may not carry on -> enqueue's answer. -> {ok, how: 'kept' | 'fresh' (its form is filled from the start, under the same id when `sessions` says so) | 'running' (already at work: nothing changed), sessions, mode, capped} or {ok: false, error?, busy?}. ('page', its page still open and left as it is, is fa's to add.)
 */
export async function continueApplication(item, {kept, refill, controller, fresh}) {
  const {store, browser, keeper, reopen, lastRun, first} = controller.heldParts || {};
  first?.(item);   // the person's form goes before the others, also when a restart is already bringing it back
  const known = lastRun?.(item.id);
  const there = await goingOn(item, kept, controller.heldParts);
  if (there) return there;
  const anew = async () => { const result = await fresh(); return result?.ok ? {...result, how: 'fresh'} : result; };
  if (!store?.mayCarryOn(kept)) return anew();   // asked before anything ends the run
  const hasCopy = !!keeper?.has(item.id, item.url);
  const batch = {chosenAt: kept.chosenAt || '', ...(refill.mode === 'auto' ? {autoConfirmedAt: kept.autoConfirmedAt, linkedinConfirmedAt: kept.linkedinConfirmedAt || ''} : {})};
  const room = await controller.canQueue(refill.mode, batch, [item]);
  if (!room.ok) return room;
  const heard = {}, mayClose = store.mayCarryOn(kept, {pageGone: false}), page = await pageOf(item, {browser, keeper, mayClose, hasCopy, heard, carries: () => store.carries(item.url, item.id, {mode: refill.mode})});   // a captcha or bot check is the person's to solve on its open page
  if (page === 'ended' || (page === 'open' && !mayClose)) return anew();
  if (page !== 'gone') return unheard(page, heard);   // the kept form stays; lib/fill-again.js wakes the browser once and says why
  const running = async now => (now?.session === item.id && await atWork(now, browser) ? {ok: true, how: 'running', sessions: [item.id], mode: now.mode, capped: ''} : null);
  const last = lastRun?.(item.id), taken = last !== known && await running(last);   // written while its page was looked for: a restart brought it back, or the browser took it
  if (taken) return taken;
  const state = await store.carryOn(item.url, item.id, {mode: refill.mode, pageGone: true});
  if (!state) {
    // Why (A91, seen live by the owner, 21 Dec 2026): a null was read as "it may not go on", but the restart had just queued the run itself: it was ended and an empty form opened, 8 of 8 answers back to 0.
    const now = await store.read(item.url).catch(() => undefined);
    if (now === undefined) return {ok: false, busy: true, code: 'store-silent'};   // a run that cannot be read is not known to have ended: nothing is replaced, the person tries again
    const back = await running(now);
    if (back) return back;
    if (hasCopy && now?.session === item.id && store.mayCarryOn(now)) return {ok: false, busy: true, code: 'not-carried'};   // it may still go on: never an empty form beside a kept one
    return anew();   // pressed, applied or ended meanwhile: the fresh start says what holds it
  }
  const how = keeper?.has(item.id, item.url) ? 'kept' : 'fresh';   // an open page was read just now, so there may be a copy that was not there at the press
  await reopen(item, state);
  return {ok: true, how, sessions: [item.id], mode: state.mode, capped: refill.capped || (refill.mode === 'auto' && state.mode === 'fill' ? 'limit' : '')};
}
