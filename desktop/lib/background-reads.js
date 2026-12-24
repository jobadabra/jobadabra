// The hidden browser's form reads (Check forms): when one may run beside the applications, handing it out, its news and its Cancel. No application is behind a read; nothing is filled or pressed.
// Moved out of background-apply-controller.js as a pure move (21 Dec 2026, the 500-line limit). Guards: test/unit/main/triage-read-controller.test.js, background-apply-controller.test.js.
import {WITH_PERSON} from './background-slots.js';
import {tellWindow} from './server-hooks.js';
import {sessionTabUrl} from './session-tab.js';

/**
 * `reader`: lib/triage-reader.js; `latest`: session -> the state the controller last wrote or read; `browserOf()`: the hidden browser; `startBrowser()`: starts or reconnects it and keeps its owner.
 * -> {readCommands, cannotRead, canRead, triageRead, cancelTriage, readNews}.
 */
export function createBackgroundReads({reader, terminals, latest, browserOf, startBrowser}) {
  // Why (13 Dec 2026, measured: Apply on 3 jobs quickly stood still for 150 s): a queued application waits for the waiting reads (commandsForPoll), so it must not hold them back too. No new read joins meanwhile (canRead), so it starts right after them.
  const readCommands = ({filling}) => {
    const next = filling || working({queued: false}) ? null : reader.take();
    return next ? [{session: next.id, url: sessionTabUrl(next.url, next.id), mode: 'read'}] : [];
  };
  // Why (13 Dec 2026, owner approved the Ready to send flow: up to 3 filled forms wait for hours while the next run checks new jobs; the same day, the 150 s wait above): an application the app still works on keeps a read
  // out, an unknown state too. One that waits for the person does not: it has its own window and nothing more is done to it (before, any open application did, #2602). One that is only queued (nothing of it is open yet)
  // keeps out a NEW read, never one that already waits: `queued: false` leaves it out (readCommands).
  const working = ({queued = true} = {}) => terminals.list().some(item => {
    const state = latest.get(item.id)?.state || item.background?.state;
    return item.background && !item.outcome && !WITH_PERSON.has(state) && (queued || state !== 'queued');
  });
  /** Why no form can be read now: 'noBrowser' (not downloaded yet) or 'busy' (an application is being filled or sent in it); '' when one can. The words: renderer/apply-triage-pick.js. */
  const cannotRead = () => (!browserOf().ready() ? 'noBrowser' : working() ? 'busy' : '');
  const canRead = () => !cannotRead();
  /** Reads one job's application form in the hidden browser without filling or pressing anything; resolves with the mode table's flags, {unreadable: true, why} when it could not be read (cannotRead, a timeout), or null after a Cancel. Takes the job ({url}). */
  let triageCancels = 0;   // counts Cancels, so a read that was waiting for the browser can tell one arrived
  async function triageRead(job) {
    const why = cannotRead();
    if (why) return {unreadable: true, why};
    // Why (#2636 and 18 Dec 2026, QA #18): reconnect or start the owned browser for every read, since a remembered owner can outlive its browser. Show startup and queue time independently.
    const generation = triageCancels, url = job?.url;
    tellWindow('triageStep', {url, step: 'browser'});
    await startBrowser();
    if (generation !== triageCancels) return null;   // Cancel came while the browser was starting: the read is never queued behind it (Gitar on #2636)
    tellWindow('triageStep', {url, step: 'queued'});
    return reader.read(url, {look: job?.look === true});
  }
  // A form read's step or answer: no application item behind it. `over`: the app gave this read up, so the extension presses nothing more for it.
  const readNews = ({action, session, step, ...rest}, id = String(session || '')) => (action === 'triage-read' ? {ok: reader.report(id, rest)} : {ok: reader.step(id, String(step || '')), ...(reader.holds(id) ? {} : {over: true}), ...(reader.looks?.(id) ? {look: true} : {})});
  const cancelTriage = () => { triageCancels += 1; return reader.cancelAll(); };
  return {readCommands, cannotRead, canRead, triageRead, cancelTriage, readNews};
}
