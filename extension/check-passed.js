// A site's check the person did on a held page: this sees it, looks at the page again, and lets the same fill go on in the same tab.
// Why (owner, 21 Dec 2026, via coordinator 27): "we should do all the things (even solving a captcha) within app … We just want to continue/resume until we get it done." The hand-over was for good before, so the person finished the form by hand.
// Invariants: nothing here solves, types or presses; only the person does the check or signs in. The page is looked at BEFORE the hand-over is lifted, so a person still busy with it is never cut off.
// A sign-in wall is not handled here yet (its own change: what the person types there needs its own guards).
// Never after a Submit press (attempt), a Stop or a Cancel. What goes on waits for the person's own Submit (desktop/lib/check-resume.js).
// Guard: desktop/test/unit/extension/check-passed.test.js.
import {atWall} from './check-wall.js';
import {decide, logBoot} from './log.js';

/** New pages looked at with no press by the person: a check page that loads itself again and again is not asked about for ever. */
export const LOOKS = 4;
/** In the page: `remember` notes the checks shown and not done yet -> whether there is one; later -> whether those very ones are done now. One the page took away or drew anew says nothing. */
export function widgetIn(remember) {
  const panel = globalThis.__jobadabraPanelForm;
  if (!panel) return false;
  const shown = panel.fields().filter(panel.isSyntheticCaptcha);   // words-ok: the panel reader's own field identity, not page knowledge
  if (remember) {
    const open = shown.filter(field => !field.filled);
    globalThis.__jobadabraHeldCheck = new Set(open.map(field => field.el));
    return open.length > 0;
  }
  const held = globalThis.__jobadabraHeldCheck;
  return !!held?.size && shown.filter(field => held.has(field.el) && field.filled === true).length === held.size;
}

/** The tab's page now: {doc: its top document's id, widget: widgetIn of any frame}, or null when it cannot be read. */
async function pageNow(tabId, remember = false) {
  const frames = await chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: widgetIn, args: [remember]}).catch(() => []);
  const top = (frames || []).find(frame => (frame.frameId ?? 0) === 0);
  return top?.documentId ? {doc: top.documentId, widget: frames.some(frame => frame.result === true)} : null;
}

/**
 * `owned()`: the session owner (background-session.mjs). `tell(session, payload)`: a report to the app -> its answer. `go(tabId)` / `hold(tabId)`: the page's own stop flag off / on.
 * `write(session, answers)`: the answers the person gave in the app while the check stood, into their fields; only after `go`.
 * `reader()`: {askKind(tab, {fresh}), readAgain(tab, job)} of fill-flow.js; `judge(tab, frameId, before)`: form-ready.js formAfterAnswer. `jobOf(tab)`: the job's address.
 */
export function createCheckPassed({owned, tell, go, write = async () => {}, hold, done, reader, judge, jobOf, isStopped, sinceOurs = () => null, note = decide}) {
  const busy = new Map();   // session -> its look or its `tried` at work: one at a time, each reads what the other wrote
  // Why (22 Dec 2026, live on 0.9.98, A: ec749aec): a site loaded its check page again every ~2 min and nothing said who had: this names our own last navigation or press before each new page, or that there was none.
  async function newPage(session, tab, check, doc) {
    if (!check.doc || doc === check.doc || doc === check.seen) return check;
    note('apply', 'check: a new page', {session, ourMoveMsAgo: sinceOurs(tab.id)});
    await owned().patch(session, {check: {...check, seen: doc}});
    return {...check, seen: doc};
  }
  /** At the hand-over: which page the person got, and whether the filled form's judge (`judged`) or the page's first look named the check. */
  async function held(session, tabId, judged) {
    if (!atWall(await owned().inspect(session))) return;
    const now = await pageNow(tabId, true);
    await owned().patch(session, {check: {doc: now?.doc || '', judged: !!judged}});
    return now ? {widget: now.widget} : {};   // whether a check that can be solved is on the page, for the app's own count
  }
  // The page after the person's step, by the AI's fresh look: 'wall' (still a check), 'on', or '' (it could not say).
  async function lookAt(tab) {
    const kind = await reader().askKind(tab, {fresh: true}).catch(() => null);
    if (!kind) return '';
    return kind.botCheck === true ? 'wall' : 'on';
  }
  // Why (22 Dec 2026, A200): a passed check was held again (two CI reds) and no line said who looked or what they saw; `by`: the person's press, or the app's poll.
  // Why (22 Dec 2026, A200; main red, run 51055911216): once the app takes the pass it may hand the job out again as `resumed` while this row is still held; that start was refused as "still at the check" and
  // posted back as a new hand-over, so a solved check was held for good. A start for a session in here waits for the next poll (background-apply.js startCommand).
  const passing = new Set();
  async function takePass(row, solved, acted) {
    const {session} = row;
    passing.add(session);
    try { return await liftHold(row, solved, acted); } finally { passing.delete(session); }
  }
  /** Tells the app the check is passed and lifts this row's hold. -> the app's reply (with the answers kept for the page), or false when the app did not take the form back or the row may not go on. */
  async function liftHold(row, solved, acted) {
    const {session} = row, told = await tell(session, {action: 'check-passed', solved, acted}).catch(() => null);
    if (told?.ok !== true) { decide('apply', 'after the check: the app did not take the form back', {session}); return false; }
    if (isStopped() || !(await owned().resumeAfterCheck(session, solved))) {
      // Why (22 Dec 2026, main red, run 50911593582): a held page again after a pass said nothing of which way it came; this names it (a stop, or the row no longer at the check).
      decide('apply', 'after the check: the resume was refused, the page stays the person\'s', {session, stopped: isStopped(), reason: row.manualReason || ''});
      await tell(session, {action: 'manual', reason: isStopped() ? 'stopped' : row.manualReason, post: 'refused pass', run: logBoot}).catch(() => null);
      return false;
    }
    return told;
  }
  async function goOn(row, tab, solved, by) {
    const {session} = row, told = await takePass(row, solved, by === 'press' || !!row.check?.actedOn);   // `acted`: the person pressed or typed; else a check gone by itself
    if (!told) return '';
    decide('apply', solved ? 'the check was solved: the fill goes on' : 'the check is behind us: the fill goes on', {session, by});
    await go(tab.id);
    if (Array.isArray(told.answers) && told.answers.length) {
      const placed = await write(session, told.answers).catch(() => []);
      if (placed?.length) await tell(session, {action: 'check-answered', placed}).catch(() => null);   // the app keeps the others; their fields are still open, so the judge or the read below asks for them
    }
    if (!(solved && row.check?.judged)) { await reader().readAgain(tab, await jobOf(tab)); return 'on'; }
    if (await judge(tab, row.frameId || 0, async () => !isStopped()).catch(() => false)) {
      if (!(await owned().inspect(session))?.manualRequired) done(tab.id);   // the judge writes no verdict of the run: without one the page stays covered (review on #5112)
      return 'on';
    }
    await owned().requireManual(session, 'judgment_unavailable');   // words-ok: our own hand-off reason id, not page knowledge
    await hold(tab.id);
    await tell(session, {action: 'manual', reason: 'judgment_unavailable'}).catch(() => null);   // words-ok: our own hand-off reason id, not page knowledge
    return '';
  }
  async function lookOnce(session, pressed) {
    const by = pressed ? 'press' : 'poll';
    const row = await owned().inspect(session), tab = atWall(row) && !isStopped() ? await chrome.tabs.get(row.tab).catch(() => null) : null;
    if (!tab || tab.pendingUrl || tab.status === 'loading') return '';
    const now = await pageNow(tab.id);
    if (!now) return '';
    const check = await newPage(session, tab, row.check || {}, now.doc);
    if (now.widget && now.doc === check.doc) return goOn(row, tab, true, by);
    const moved = !!check.doc && now.doc !== check.doc && now.doc !== check.looked, looks = pressed ? 0 : check.looks || 0;
    if (!pressed && (!moved || looks >= LOOKS)) return '';
    const seen = await lookAt(tab);
    decide('apply', 'check: looked again', {session, by, saw: seen || 'no answer'});
    if (seen === 'on') return goOn(row, tab, false, by);
    // An AI that did not answer leaves the page unexamined: the next poll looks again, within LOOKS (review on #5112).
    if (!seen) { await owned().patch(session, {check: {...check, looks: looks + 1}}); return ''; }
    await pageNow(tab.id, true);   // a check on the new page is remembered too, so solving it is seen
    // Asked again only after the person's own step: Continue, or a click or key on an EARLIER page (`actedOn`). The site's own reload is not their try.
    const acted = pressed || (!!check.actedOn && check.actedOn !== now.doc);
    await owned().patch(session, {check: {...check, doc: now.doc, looked: now.doc, looks: looks + 1, actedOn: acted ? '' : check.actedOn || ''}});
    await tell(session, {action: 'check-still', pressed, looks: looks + 1, acted}).catch(() => null);
    return 'still';
  }
  async function oneAtATime(session, work) {
    const run = work();
    busy.set(session, run);
    try { return await run; } finally { busy.delete(session); }
  }
  /** The person is at this held page: opened its live view, or `acted` (a click or a key in it). The looks start again, and an open check on it is remembered so solving it is seen without a look. */
  async function tried(session, {acted = false} = {}) {
    while (busy.has(session)) await busy.get(session).catch(() => {});
    return oneAtATime(session, async () => {
      const row = await owned().inspect(session), tab = atWall(row) && !isStopped() ? await chrome.tabs.get(row.tab).catch(() => null) : null;
      if (!tab) return false;
      const check = row.check || {}, known = await pageNow(tab.id), now = known && known.doc !== check.doc ? await pageNow(tab.id, true) : known;   // reading a page anew would forget a check already solved on it
      if (!now) return false;
      const open = now.doc !== check.doc && now.widget;
      await owned().patch(session, {check: {...check, looks: 0, ...(open ? {doc: now.doc, looked: now.doc} : {}), ...(acted ? {actedOn: now.doc} : {})}});
      return true;
    });
  }
  /** One look at a held page. `pressed`: the person's Continue asks, whatever changed. -> 'on' (the fill goes on), 'still' (the page still asks) or '' (nothing to say). One at a time per session. */
  async function look(session, {pressed = false} = {}) {
    if (busy.has(session)) { if (pressed) decide('apply', 'check: a press while a look runs', {session}); return ''; }
    return oneAtATime(session, () => lookOnce(session, pressed));
  }
  /** Before a bot check is judged: the pass a solved check gave ends on another document, or once a check is open on this one (review on #5112: it would have stayed for the whole session). */
  async function expire(session, tabId) {
    const row = await owned().inspect(session);
    if (!row?.checkDone) return;
    const now = await pageNow(tabId, true);
    if (now && (now.doc !== row.check?.doc || now.widget)) await owned().patch(session, {checkDone: false});
  }
  /** The app's start of `command`'s session, unless the pass of its check is being taken (-> null; the next poll sends it again). A refused start is written with its reason. -> the owner's answer. */
  async function start(command) {
    const {session, resumed} = command;
    if (passing.has(session)) { note('apply', 'a start waits: the pass of its check is being taken', {session}); return null; }
    const launch = await owned().start(command);
    if (!launch.ok) note('apply', 'a start was refused', {session, reason: String(launch.reason || launch.error || '').slice(0, 80), resumed: resumed === true});
    return launch;
  }
  return {held, look, tried, expire, start};
}
