// The code step of an application whose site e-mailed a code after Send, in the drawer: what the page asks, the person's code into the form, their Send, and whether the site refused it. The page: ready-fill/code-step.mjs.
// Invariants: the code is held only for the time it is typed, never kept, logged or given back; only a run the person or their Full automation has sent (submittedAt) and whose page is open has this step; nothing is sent but by the
// person's Send here; "refused" is the judge's reading of the page after that Send (judged(), from server-pages.js), with the boxes still there and the page having answered: never a clock.
// Why (owner, 23 Dec 2026): the drawer counted a code's eight boxes as "8 things left". Guard: test/unit/main/code-step.test.js, test/guards/safety/code-never-kept.test.js.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './root.js';
import {openCdpSession} from './cdp-session.js';
import {openFrameTargets} from './frame-targets.js';
import {mayAskCode} from '../renderer/code-asked.js';

const pageModule = () => import(pathToFileURL(path.join(ROOT, 'desktop', 'ready-fill', 'code-step.mjs')).href);
const steps = new Map();   // session -> {sending, refused}: what the page itself cannot say; gone with the app, as the page is
const asked = new Map();   // session -> {said, asks}: `said`, the judge's word on the last page it read (undefined: none yet); `asks`: a code is asked, what every screen shows
const BOXES_MS = 5000;   // a page that does not answer never holds the hand-over
const CODE_MAX = 64;
const NO_ANSWER_MS = 60000;   // a Send the page never answered: Send can be pressed again. Never "refused".

/** The judge read the page after the press of `at` (ms) in `session`: `verdict` {confirmation, botCheck, after, error} (confirmation-judge.js). Only that press's own reading counts, never one of the Send before it. */
export function judged(session, verdict, at) {
  const step = steps.get(String(session || ''));
  if (!step?.sending || !(at >= step.at)) return;
  if (verdict.confirmation) { asked.delete(String(session)); steps.delete(String(session)); return; }
  step.verdict = verdict.error ? 'unknown' : 'no';
}

/** Whether the site of `session` asks for a code it e-mailed: the one answer of the row, the drawer, the bell and the away message. Gone with the app, as the page is. */
export const codeAsked = session => asked.get(String(session || ''))?.asks === true;

/** Whether the judge read the page of `session` as asking for a code, its boxes found or not: such a page is never read into the kept form (kept-forms-keeper.js). */
export const codePage = session => { const told = asked.get(String(session || '')); return told?.said === true || told?.asks === true; };

/** The run of `session` fills again: nothing an earlier page asked stands. */
export const forgetCode = session => { asked.delete(String(session || '')); };

/** The judge's `verdict` on the page after a Send that its site stopped, before the hand-over is told: a code is asked when the judge says so and `boxes(session)` finds its boxes on the page. */
export async function noteCodeAsked(session, verdict, boxes = pageBoxes) {
  const id = String(session || ''), said = verdict.codeAsked === true;
  if (!id) return;
  let timer;
  const found = said && await Promise.race([Promise.resolve(boxes(id)).catch(() => false), new Promise(done => { timer = setTimeout(done, BOXES_MS, false); })]);
  clearTimeout(timer);
  asked.set(id, {said, asks: !!found});
}
let pageBoxes = async () => false;
/** The app's own look at a held page's code boxes (code-step-handlers.js). */
export const setPageBoxes = look => { pageBoxes = look; };

/**
 * `page(session)` -> the held tab's CDP address or null; `background(session)` -> its run; `control(session)` -> the button the application was sent with.
 * `told(session)`: what codeAsked says of it changed. -> {look(session), boxes(session), use(session, code), send(session)}. boxes: whether the page shows a code's boxes. look: {asks: false} or {asks: true, boxes, filled, address, sending, refused}.
 */
export function createCodeStep({page, background, control = async () => '', clock = Date.now, log = () => {}, told = () => {}, openCdp = openCdpSession, core = null}) {
  const lines = new Map();   // one at a time per session: a look must not read boxes half typed
  const inTurn = (session, job) => {
    const run = (lines.get(session) || Promise.resolve()).then(job, job), tail = run.catch(() => {});
    lines.set(session, tail);
    tail.then(() => { if (lines.get(session) === tail) lines.delete(session); });
    return run;
  };
  const settle = (session, asks) => {
    const before = codeAsked(session);
    asked.set(session, {...asked.get(session), asks});
    if (before !== asks) told(session);
  };
  async function onPage(session, work) {
    if (!mayAskCode(background(session))) { steps.delete(session); asked.delete(session); return null; }
    return reach(session, work);
  }
  async function reach(session, work) {
    const address = await page(session).catch(() => null);
    if (!address) return null;
    let cdp = null, frames = null;
    try {
      cdp = await openCdp(address); frames = openFrameTargets(address, openCdp);
      return await work(cdp, {targets: frames.list}, core || await pageModule());
    } catch (error) {
      log('apply', 'the code step could not reach the page', {session, error: String(error?.name || 'failed')});
      return null;
    } finally { await frames?.close(); await cdp?.detach().catch(() => {}); }
  }
  const NONE = {asks: false};
  // The judge read this page as no code (a robot check with small boxes): the step is the check's. No word yet: the boxes decide until it comes.
  const look = session => inTurn(session, async () => (await onPage(session, async (cdp, frames, core) => {
    if (asked.get(session)?.said === false) return NONE;
    const step = steps.get(session) || {};
    let read = await core.readCode(cdp, frames);
    if (!read) return step.sending && !step.verdict && clock() - step.at < NO_ANSWER_MS ? {asks: true, boxes: 0, filled: 0, address: '', sending: true, refused: false} : (settle(session, false), NONE);   // the page moves on: its answer is being read
    settle(session, true);
    if (step.sending && ((step.verdict && read.answered) || clock() - step.at > NO_ANSWER_MS)) {
      const refused = step.verdict === 'no' && read.answered;
      if (refused) { await core.clearCode(cdp, frames); read = {...read, filled: 0}; }
      log('apply', 'code step: the site answered', {session, refused});
      steps.set(session, {refused});
    }
    const {sending = false, refused = false} = steps.get(session) || {};
    return {asks: true, boxes: read.boxes, filled: read.filled, address: read.address, sending, refused: refused && read.filled < read.boxes};
  })) || NONE);
  const use = (session, code) => inTurn(session, async () => {
    const text = String(code ?? '');
    if (!text.trim() || text.length > CODE_MAX || steps.get(session)?.sending) return {ok: false, why: 'length'};
    const done = await onPage(session, (cdp, frames, core) => core.useCode(cdp, text, frames)) || {ok: false, why: 'gone'};
    if (done.ok) steps.delete(session);
    log('apply', 'code step: code put in the form', {session, ok: done.ok, why: done.why || ''});
    return done;
  });
  const send = session => inTurn(session, async () => {
    if (steps.get(session)?.sending) return {ok: true};   // pressed already: never twice
    const button = await control(session).catch(() => '');
    steps.set(session, {sending: true, at: clock()});   // before the press: the page's answer may be judged while it is made
    const done = await onPage(session, (cdp, frames, core) => core.pressCode(cdp, button, frames)) || {ok: false, why: 'gone'};
    if (!done.ok) steps.delete(session);
    log('apply', 'code step: the person\'s Send', {session, ok: done.ok, why: done.why || ''});
    return done;
  });
  const boxes = session => inTurn(session, async () => !!await reach(session, (cdp, frames, core) => core.readCode(cdp, frames)));
  return {look, boxes, use, send};
}
