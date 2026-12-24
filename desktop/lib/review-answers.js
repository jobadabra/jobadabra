// The review before Send (owner, 21 Dec 2026: "there should be a review of the session. See all the form fields (answers)"): the answers of a held form as its open page holds them, the person's
// correction of one of them, and the check at Send that the page still holds what they were shown. The page is read by ready-fill/form-answers.mjs.
// Invariants: a value shown came from the page just now, or is said to be the saved copy with its time (an earlier step's, or a closed page's); a correction is only in a form that waits for the
// person's Send; nothing here presses anything; no answer is ever logged or reported, only counts and fixed codes.
// Guard: test/unit/main/review-answers.test.js, integration/extension/form-answers.test.mjs.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './root.js';
import {openCdpSession} from './cdp-session.js';
import {openFrameTargets} from './frame-targets.js';
import {startAttempt} from './flow-health.js';
import {reportProblem} from './problem-report.js';
import {ANSWER_MAX} from './held-answer.js';
import {reliability} from './reliability-records.js';

const module = name => import(pathToFileURL(path.join(ROOT, 'desktop', 'ready-fill', name)).href);
const pageModules = async () => ({...await module('form-answers.mjs'), pageFacts: (await module('live.mjs')).pageFacts});
const plain = text => String(text || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 300);

/** Pure: the saved answers of a form (kept-forms.js keptAnswers) that its open page does not ask: an earlier step's. `rows`: readAnswers', [] for a closed page. -> [{id, label, kind: 'page', value, readable, required, saved: true}]. */
export function savedRows(kept, rows = []) {
  const asked = new Set(rows.map(row => plain(row.label)));
  return (kept?.answers || []).filter(({label, answer}) => plain(label) && !asked.has(plain(label)) && String(answer?.value ?? '') !== '')
    .map(({field, label, answer}, at) => ({id: `saved:${at}:${field}`, label, kind: 'page', value: String(answer.value), readable: true, required: false, saved: true}));
}

/**
 * `page(session)` -> the held tab's loopback CDP address, null when it is closed; `kept(session)` -> its saved answers; `savedAt(session)`; `ready(session)`: it waits for the person's Send; `keepEdit(session)` saves an edit;
 * `keepFile(session, slot, file)` the person's own file; `handBack(session)`: the form is theirs to finish again (Needs you), never one whose Send may have been pressed.
 * -> {read(session), set(session, {id, label, value}), setFile(session, {id, label}, file), changedBeforeSend(session, cdp, frames, shown)}.
 */
/** Whether a form of this background run is there to be read: waiting for the person's Send, or handed to them. Not while it comes back after a restart, and not once sent. */
export const formStands = background => ['ready_for_review', 'needs_user_handoff'].includes(background?.state);

export function createReviewAnswers({page, kept = () => null, savedAt = () => null, ready = () => false, stands = ready, keepEdit = async () => null, keepFile = () => null, handBack = async () => false, log = () => {}, openCdp = openCdpSession, core = null, start = startAttempt, report = reportProblem}) {
  const told = new Set();   // session + code: one that stays unreadable is reported once, not at every redraw
  // How we would know on a computer that is not ours: one failed "Apply in the background" attempt at its send step, with a code (lib/flow-health.js); never a question or an answer.
  const first = key => !told.has(key) && !!told.add(key);
  const tell = (session, reason, outcome = 'failed') => {
    if (!first(`${session}\n${reason}`)) return;
    const attempt = start('background', 'review');
    attempt.step('send'); attempt.end(outcome, reason);
  };
  const slow = session => tell(session, 'send-slow', 'ok');   // it went out: heard of, and no failed try
  async function onPage(session, work) {
    const address = await page(session).catch(() => undefined);
    if (!address) return {ok: false, closed: address === null, busy: address === undefined};
    let cdp = null, frames = null;
    try {
      cdp = await openCdp(address); frames = openFrameTargets(address, openCdp);
      return await work(cdp, {targets: frames.list}, core || await pageModules());
    } catch (error) {
      log('apply', 'the review could not reach the form', {session, error: String(error?.name || 'failed')});
      return {ok: false, busy: true};
    } finally { await frames?.close(); await cdp?.detach().catch(() => {}); }
  }
  // What is still open is the page check's word, the same one Send asks (live.mjs pageFacts), never a second rule of this file.
  const leftOf = async (cdp, frames, {pageFacts}) => ((await pageFacts(cdp, frames))?.left || []).map(one => one.label);
  // -> {ok, rows, saved, savedAt, open: [label]}; a closed page: {ok: true, closed: true, rows: [], saved}; {ok: false} when an open page did not answer.
  function shown(session, rows, open) {
    const unread = rows.filter(row => !row.readable).length;
    const kinds = rows.filter(row => !row.readable).map(row => `${row.shape || row.kind}${row.required ? ' required' : ''}`);
    log('apply', 'review of a filled form', {session, questions: rows.length, unread, open: open.length, ...(unread ? {kinds} : {})});
    // Looking at a form is no send: an unreadable required answer is its own kind of problem, one report per form and shape.
    const hidden = rows.find(row => !row.readable && row.required);
    if (hidden && first(`${session}\nunread ${hidden.shape}`)) report({key: session, signal: 'state', check: 'review-unread', code: hidden.shape});
    // Why (A298, 24 Dec 2026): a drawer opened while its form came back after a restart, or read once it was sent, holds nothing to read; only a form that stands must show its answers.
    if (!rows.length && stands(session)) tell(session, 'review-no-answers');
    return {ok: true, rows, saved: savedRows(kept(session), rows), savedAt: savedAt(session), open};
  }
  // Why (owner's 0.9.85 QA, #5117 part 3): a page can ask something new after the form became Ready to send; it stayed there although it could not be sent. Read in turn: a box is empty for a moment while a
  // correction is typed into it, and that must never send the form back.
  const read = session => inTurn(session, () => readNow(session));
  async function readNow(session) {
    const result = await onPage(session, async (cdp, frames, page) => ({rows: await page.readAnswers(cdp, frames), open: await leftOf(cdp, frames, page)}));
    if (Array.isArray(result.rows)) {
      if (result.open.length && ready(session)) await handBack(session);
      return shown(session, result.rows, result.open);
    }
    if (result.closed) return {ok: true, closed: true, rows: [], saved: savedRows(kept(session)), savedAt: savedAt(session), open: []};
    tell(session, 'review-page-silent');
    return {ok: false};
  }
  async function set(session, ask) {
    const value = String(ask?.value ?? '');
    if (!ready(session)) return {ok: false, why: 'not_ready'};
    if (value.length > ANSWER_MAX) return {ok: false, why: 'too_long'};
    return change(session, (cdp, frames, page) => page.setAnswer(cdp, {id: String(ask?.id || ''), label: String(ask?.label || ''), value}, frames));
  }
  async function setFile(session, ask, file) {
    if (!ready(session)) return {ok: false, why: 'not_ready'};
    return change(session, (cdp, frames, page) => page.setFile(cdp, {id: String(ask?.id || ''), label: String(ask?.label || '')}, file, {...frames, onSlot: slot => keepFile(session, slot, file)}));
  }
  // One change of the held page, saved, and what it left open. A required answer emptied by it makes the form the person's to finish (owner, 21 Dec 2026: Ready to send has nothing left to do but Send).
  // Why (21 Dec 2026, Codex on #5083): a correction focuses a control and then types into whichever has the focus, so two at once could put one answer into the other's field. One at a time per session.
  const lines = new Map();
  const inTurn = (session, job) => {
    const run = (lines.get(session) || Promise.resolve()).then(job, job);
    const tail = run.catch(() => {});
    lines.set(session, tail);
    tail.then(() => { if (lines.get(session) === tail) lines.delete(session); });
    return run;
  };
  const change = (session, work) => inTurn(session, () => changeNow(session, work));
  async function changeNow(session, work) {
    const done = await onPage(session, async (cdp, frames, page) => { const result = await work(cdp, frames, page); return result.ok ? {...result, open: await leftOf(cdp, frames, page)} : result; });
    log('apply', 'an answer corrected in the review', {session, ok: !!done.ok, why: done.why || ''});
    if (done.ok) {
      reliability.mark(session, 'corrected');
      await keepEdit(session);   // the saved copy follows at once: a restart brings the corrected answer back
      const needsYou = done.open.length > 0 && !!(await handBack(session));
      return {ok: true, open: done.open, needsYou};
    }
    if (done.why === 'refused') tell(session, 'review-correction-refused');
    return {ok: false, why: done.why || (done.closed ? 'closed' : 'busy')};
  }
  // Why (21 Dec 2026, via coordinator 27): what is sent must be what the person read. -> the labels that differ now, [] when none, null when the page did not answer.
  async function changedBeforeSend(session, cdp, frames, before) {
    const {readAnswers, changedSince} = core || await pageModules(), now = await readAnswers(cdp, frames).catch(() => null);
    const changed = now && changedSince(before, now);
    if (!changed || changed.length) tell(session, changed ? 'send-form-changed' : 'review-page-silent');
    return changed;
  }
  return {read, set, setFile, changedBeforeSend, turn: inTurn, tell, slow};
}
