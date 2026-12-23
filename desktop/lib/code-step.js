// The code step of an application whose site e-mailed a code after Send, in the drawer: what the page asks, the person's code into the form, their Send, and whether the site refused it. The page: ready-fill/code-step.mjs.
// Invariants: the code is held only for the time it is typed, never kept, logged or given back; only a run the person or their Full automation has sent (submittedAt) and whose page is open has this step; nothing is sent but by the
// person's Send here; "refused" is the judge's reading of the page after that Send (judged(), from server-pages.js), with the boxes still there and the page having answered: never a clock.
// Why (owner, 23 Dec 2026): the drawer counted a code's eight boxes as "8 things left". Guard: test/unit/main/code-step.test.js, test/guards/safety/code-never-kept.test.js.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './root.js';
import {openCdpSession} from './cdp-session.js';
import {openFrameTargets} from './frame-targets.js';

const pageModule = () => import(pathToFileURL(path.join(ROOT, 'desktop', 'ready-fill', 'code-step.mjs')).href);
const steps = new Map();   // session -> {sending, refused}: what the page itself cannot say; gone with the app, as the page is
const CODE_MAX = 64;
const NO_ANSWER_MS = 60000;   // a Send the page never answered: Send can be pressed again. Never "refused".

/** The judge read the page after the press of `at` (ms) in `session`: `verdict` {confirmation, botCheck, after, error} (confirmation-judge.js). Only that press's own reading counts, never one of the Send before it. */
export function judged(session, verdict, at) {
  const step = steps.get(String(session || ''));
  if (!step?.sending || !(at >= step.at)) return;
  if (verdict.confirmation) { steps.delete(String(session)); return; }
  step.verdict = verdict.error ? 'unknown' : 'no';
}

/** Whether this run may have a code step: sent, and handed over for the site's check. */
export const mayAskCode = background => !!background?.submittedAt && ['needs_user_handoff', 'manual_submit_required'].includes(background.state) && background.reason === 'captcha_runtime';   // words-ok: our own hand-off reason id

/**
 * `page(session)` -> the held tab's CDP address or null; `background(session)` -> its run; `control(session)` -> the button the application was sent with.
 * -> {look(session), use(session, code), send(session)}. look: {asks: false} or {asks: true, boxes, filled, address, sending, refused}.
 */
export function createCodeStep({page, background, control = async () => '', clock = Date.now, log = () => {}, openCdp = openCdpSession, core = null}) {
  const lines = new Map();   // one at a time per session: a look must not read boxes half typed
  const inTurn = (session, job) => {
    const run = (lines.get(session) || Promise.resolve()).then(job, job), tail = run.catch(() => {});
    lines.set(session, tail);
    tail.then(() => { if (lines.get(session) === tail) lines.delete(session); });
    return run;
  };
  async function onPage(session, work) {
    if (!mayAskCode(background(session))) { steps.delete(session); return null; }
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
  const look = session => inTurn(session, async () => (await onPage(session, async (cdp, frames, core) => {
    const step = steps.get(session) || {};
    let read = await core.readCode(cdp, frames);
    if (!read) return step.sending && !step.verdict && clock() - step.at < NO_ANSWER_MS ? {asks: true, boxes: 0, filled: 0, address: '', sending: true, refused: false} : NONE;   // the page moves on: its answer is being read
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
  return {look, use, send};
}
