// The AI's veto on an APPLICATION form's "Ready to submit" (owner, 8 Oct 2026: the account page's "ready?" judgment, ported). The panel counts required boxes by HTML; when that count says
// everything is filled, the AI reads the page's real state (a consent that is a link, a custom picklist, an error shown) and may say "needs you: <label>"; the worker then sets the page's
// data-jobadabra-needs, which the panel shows instead of "Ready". It only ever VETOES a ready claim: it never accepts a consent, never presses Submit, and without AI nothing changes.
// The answer is kept per tab for the sketch it was given (asked again only when the page changed), one look at a time. Guards: app-core/test/form-ready.test.js, desktop/test/unit/main/form-judge.test.js.
import {backgroundContext, backgroundFormReady} from './background-apply.js';
import {submissionPage} from './background-submit.js';
import {secondLook} from './check-second-look.js';
import {apiFor, gaveUpOn, settings} from './flow.js';
import {decide} from './log.js';
import {flagAccount} from './account-fill.js';
import {attachedFilesShown, sketchOf} from './judge-sketch.js';
import {pressNext} from './next-step.js';
import {onTop} from './on-top.js';
import {retryRefusedFormats} from './format-retry.js';
import {endSilence, handedToPerson} from './ladder/silence.js';

// What the panel says for each kind of block the AI named (fixed words of the product, not a reading of the page).
const BLOCKED_WORDS = {dialog: 'a dialog is open over the form', error: 'the site shows an error about what was entered', overlay: 'something is covering the form', gone: 'the application is no longer on the page'};
export const blockedWords = kind => BLOCKED_WORDS[kind] || BLOCKED_WORDS.overlay;

// A blocked page is judged once more a little later (11 Oct 2026, Louis Vuitton: a "wait, importing" dialog covered the form for a few seconds and then went): a page that recovers is not a failure, one that does not stays blocked.
// fileMs: the longest a form waits for a file we attached to show on the page before it is judged (measured: 6 s on the recorded upload group); the page ends the wait, not the clock.
export const timing = {recheckMs: 8000, fileMs: 8000, stepMaxMs: 180000};
// A page the judge never answers (no AI, an answer that is not one of the fixed words) is asked a few times, then left to the panel's own count until the page changes: every look
// before this asked again (beta 17 Oct 2026, a sign-in form ending at the person: 595 account-judge calls in 5 minutes, one a second, to the end of the run). Guard: app-core/test/form-ready.test.js.
export const MAX_NO_ANSWER = 3;
const looking = new Map(), judged = new Map(), unanswered = new Map();
/** -> the judge's step to mark on the page: middle or final, else null (unsure or none said). */
export const stepMark = answer => (['middle', 'final'].includes(answer?.step) ? answer.step : null);
/**
 * In the page: the form judge's step on <html data-jobadabra-form-step> (middle | final), read by the panel, whose count of filled boxes cannot tell one step of a multi-step form from the
 * last. null removes it (the judge was unsure). Runs injected, so it holds no outside name.
 * Why (13 Nov 2026, owner, LinkedIn Easy Apply 4a: "Two PRs (Recommended)"): the panel said "Ready to submit" on step 2 of LinkedIn's Easy Apply, whose step 2 sends nothing.
 * @param {'middle'|'final'|null} step the judge's step for the page state just judged
 * @returns {void}
 */
export function markFormStep(step) { if (step) document.documentElement.setAttribute('data-jobadabra-form-step', step); else document.documentElement.removeAttribute('data-jobadabra-form-step'); }
// The structure says the form is ready: every counted required field is filled, on an application page (not an account page).
export const claimsReady = payload => !!payload && !payload.account && Number(payload.total) > 0 && Number(payload.left) === 0;

// world 'MAIN': the page's own world, where the fill kit's field-name reader lives (the judge's sketch and its layer name fields as the panel does).
const run = (tab, frameId, func, args = [], world) => chrome.scripting.executeScript({target: {tabId: tab.id, frameIds: [frameId ?? 0]}, func, args, ...(world ? {world} : {})}).then(rows => rows?.[0]?.result).catch(() => undefined);

// The fill of this tab still running (fill-flow.js writes <html data-jobpilotto-fill> on the top page): the page is half filled while the AI's answers are on their way, so the panel's count can
// look ready over boxes not written yet (12 Oct 2026, HelloFresh in the app: "needs First Name*" 0.6 s after the first fields, over a sketch with every box empty; the stale flag stayed and the
// phone retry never ran). The panel's claim is not judged then: the fill's own end judges the settled page (formNext). Guard: app-core/test/form-ready.test.js, recorded case judge-waits-for-fill-1.
const fillRunning = tab => run(tab, 0, () => { try { return JSON.parse(document.documentElement?.dataset.jobpilottoFill || '{}').state === 'running'; } catch { return false; } }).then(Boolean);

export async function formReady(tab, frameId, payload) {
  if (!claimsReady(payload)) return;
  if (await fillRunning(tab)) return;
  return askForm(tab, frameId, false, null, 'report');
}

// After a fill, whatever the panel's count says (owner, 9 Oct 2026: the CV was in, the step was done, nothing asked what comes next because the count of HTML-required boxes was not "ready"):
// the AI looks at the page's real state once per page state, and a middle step's own next button is pressed (next-step.js).
export const formNext = (tab, frameId = 0, by = 'fill') => askForm(tab, frameId, false, null, by);
/**
 * Forget this tab's last page judgment, so the next formNext asks the AI again even when the page looks as it did.
 * Why (#2221, owner 27 Oct 2026: "clicking check again does nothing"): the panel's Check again and Fill again want a fresh look; a "needs you" the person has dealt with is cleared.
 * @param {number} tabId the tab whose judgment is dropped
 * @returns {void} never throws (a tab never judged is a no-op)
 */
export const forgetJudged = tabId => { judged.delete(tabId); unanswered.delete(tabId); };
/** -> true when the last look at this tab, since forgetJudged, got no answer from the app's judge. */
export const gotNoAnswer = tabId => unanswered.has(tabId);
/** -> true when that look could not reach the app at all (no reply of any kind), not a busy or unsure AI. */
export const appUnreached = tabId => unanswered.get(tabId)?.down === true;

// The fill ladder's fill_verify in SHADOW (spec docs/superpowers/specs/2026-10-12-fill-ladder.md, PR 3; owner, 12 Oct 2026: one zoo pass + one pool pass, then repair goes live): asked
// on the same settled sketch when a control did not keep what the fill gave it (match "no"), or the judge names as missing a control the fill's match says it kept. Its verdicts are only
// logged; nothing acts on them. Not awaited: the panel never waits for it. Guard: app-core/test/form-ready.test.js.
// The kinds of value that are contact details: one that sits in a sentence asking something (a phone number in a yes/no question) is asked about too, though the box holds it (13 Oct 2026).
const CONTACT_KINDS = ['phone', 'email_shaped', 'dial_code'];
const asksQuestion = label => { const words = String(label || '').replace(/[\s*]+$/, '').split(/\s+/).filter(Boolean); return words.length >= 4 && /[?？]$/.test(words.at(-1)) || words.length > 8; };
export const wantsFillCheck = (sketch, answer) => (sketch?.controls || []).some(item => item.match === 'no' || item.match === 'yes' && CONTACT_KINDS.includes(item.answer) && asksQuestion(item.label))
  || (!!answer?.needs && (sketch?.controls || []).some(item => item.match === 'yes' && item.label === answer.needs));
function shadowCheck(tab, config, sketch, answer, host) {
  if (!wantsFillCheck(sketch, answer)) return;
  apiFor(tab.id, config, '/extension/account-judge', {method: 'POST', body: JSON.stringify({phase: 'fill', sketch})}).then(found => {
    if (found?.counts) decide('fill', 'fill check (shadow)', {host, ...found.counts, contradiction: !!answer?.needs});
  }).catch(() => {});
}

// The one reader of a step that changed in place after Continue (next-step-read.js; fill-flow.js hands it in, as ladder/dead-end.js useReporter: no import cycle).
let readNextStep = async () => {};
/** Hands in the reader ((tab, signature before the press, frame) -> promise) called after a pressed Continue; fill-flow.js sets it once at load. A failing reader is ignored: the page is then read by the old ways (a load, the 30 s sweep). */
export const useNextStepRead = fn => { readNextStep = fn; };

const sigOf = sketch => JSON.stringify([sketch.controls, sketch.buttons, sketch.texts, sketch.frames, sketch.onTop]);
/** -> the signature of the page's state as the judge is asked about it (controls, buttons, texts, frames, the layer on top), or '' when the page cannot be read. The same value askForm keeps per tab, so "did the step change" and "was this state judged" are one comparison. */
export async function pageSignature(tab, frameId = 0) {
  const sketch = await sketchOf(tab.id, frameId, 'MAIN');
  if (!sketch) return '';
  sketch.onTop = await run(tab, frameId, onTop, [], 'MAIN') || null;
  return sigOf(sketch);
}

// No answer for this page state: counted (MAX_NO_ANSWER), and an earlier step's mark is cleared, so a later step the judge did not answer never reads "Ready to continue" (Gitar on #4054).
async function noAnswer(tab, frameId, sig, silent, down = false) {
  unanswered.set(tab.id, {sig, n: silent?.sig === sig ? silent.n + 1 : 1, down});
  await run(tab, frameId, markFormStep, [null]);
}

// The mark goes once the new step's read is over, however it ended (nothing changed, the tab moved, a page with nothing to fill): only its own press's mark, never a later step's.
const nextStepPressed = (pressed, tab, before, frameId) => {
  if (!pressed) return;
  const mark = stepping.get(tab.id);
  readNextStep(tab, before, frameId).catch(() => {}).finally(() => { if (stepping.get(tab.id) === mark) stepping.delete(tab.id); });
};

// The page as the judge reads it, once the files we attached show on it (timing.fileMs at most).
async function settledSketch(tab, frameId, mode) {
  const files = await attachedFilesShown(tab.id, frameId, 'MAIN', timing.fileMs);
  if (files?.waited) decide('upload', files.shown ? 'waited until the attached file showed' : 'the attached file never showed: judged without it', {ms: files.waited});
  const inspected = mode === 'auto' ? await run(tab, frameId, submissionPage, ['inspect', {mode}], 'MAIN') : null;
  return {sketch: await sketchOf(tab.id, frameId, 'MAIN'), seal: inspected?.seal};
}

/** The judge's verdict to act on: a check it named is looked at once more before anything is handed over (check-second-look.js). */
// Why (24 Dec 2026, CI run 51541338060 and once locally): a look that began while the form was still held at a check carried that old state; the person's pass landed meanwhile, so the look's "check"
// skipped the second look (held forms get none) and then handed the passed form over again: their "Check again" did nothing. The run is read again here, after the judge answered.
const settledVerdict = async (tab, frameId, config, background, first) => secondLook({context: await backgroundContext(tab.id).catch(() => background), ...first,
  inPage: func => run(tab, frameId, func),
  inspect: () => run(tab, frameId, submissionPage, ['inspect', {mode: background.mode}], 'MAIN'),
  read: async () => {
    const page = await settledSketch(tab, frameId, background.mode);
    if (page.sketch) page.sketch.onTop = await run(tab, frameId, onTop, [], 'MAIN') || null;
    return page;
  },
  ask: sketch => apiFor(tab.id, config, '/extension/account-judge', {method: 'POST', body: JSON.stringify({phase: 'form', again: 'check', sketch, background})})});

// Tabs between our own "next step" press and that step's fill: tab id -> the press's mark. Why (22 Dec 2026, A167, run 50981394878): a second check judged step 2 about 50 ms after our own
// "Save and continue", before anything was filled there, and its hand-back stopped every later fill. A look that begins in this window says nothing about the new step, so none is taken.
// A site's check, a sign-in and the person's Stop do not come through here. Guard: desktop/test/unit/extension/step-handback.test.js.
const stepping = new Map();
// The window always ends: the fill's end, the step's read settling (also a throw, a moved or closed tab), and at the latest timing.stepMaxMs, for a read that never settles, so no job sits unjudged.
const midStep = tabId => (stepping.get(tabId)?.until || 0) > Date.now();
/** The new step's fill has ended (fill-flow-steps.js): its verdict may be asked again. */
export const stepFilled = tabId => { stepping.delete(tabId); };

// One look at a time per tab (`looking` holds the one running). -> true when the judge answered for this page state, false when it was not asked or said nothing.
async function askForm(tab, frameId, again = false, before = null, by = 'retry') {
  if (looking.has(tab.id)) return false;
  if (!before && midStep(tab.id)) { decide('panel', 'form check skipped: the new step is not filled yet', {by}); return false; }   // `before`: the person's own answer, judged as they asked
  const look = lookOnce(tab, frameId, again, before, by);
  looking.set(tab.id, look);
  let seen;
  try { seen = await look; } finally { looking.delete(tab.id); }
  nextStepPressed(seen.pressed, tab, seen.sig, frameId);   // after `looking` is free: the new step's own fill asks this judge again
  return seen.answered;
}

/**
 * The person's answer went into a held form: judge the page afresh and say whether that judge answered. A judge already running is waited out first, and `before` (it lifts the hand-over;
 * false: not lifted, nothing is asked) runs while no other judge can start, so a verdict from before the app took the form back never meets a form that goes on.
 * Why (19 Dec 2026, session cb69f88b): writing the answer makes the page report itself; that early judge had no proof, the fresh one was skipped while it ran, and the answered form was
 * handed to the person again. Guard: desktop/test/unit/extension/held-answer-judge-race.test.js.
 */
export async function formAfterAnswer(tab, frameId, before) {
  while (looking.has(tab.id)) await looking.get(tab.id).catch(() => {});
  return askForm(tab, frameId, false, before, 'answer');
}

// The judge's answer, logged and shown on the page: the panel's flag and the step it words.
async function showVerdict(tab, frameId, config, sketch, answer, by) {
  let host = ''; try { host = new URL(tab.url).hostname; } catch { /* no address */ }
  decide('panel', `application form ready?: ${answer.answer}`, {host, by, step: answer.step || '', ...(answer.fileState ? {file: answer.fileState} : {}), ...(answer.answer === 'blocked' ? {blocked: answer.blockedKind || 'overlay'} : {}), ...(answer.needs ? {needs: answer.needs.slice(0, 60), seen: sketch.controls.filter(item => item.required).map(item => `${item.type}:${item.state}`).join(',').slice(0, 120)} : {})});   // seen: what the AI was shown of the required controls (types and states, never labels or values)
  shadowCheck(tab, config, sketch, answer, host);   // the fill ladder's fill_verify, logged only (below)
  if (handedToPerson(answer)) endSilence(tab.id);   // handed to the person: Submit or their choice is next (ladder/silence.js)
  await run(tab, frameId, flagAccount, [answer.answer === 'blocked' ? blockedWords(answer.blockedKind) : answer.answer === 'needs_person' ? answer.needs || '' : null]);
  await run(tab, frameId, markFormStep, [stepMark(answer)]);   // the panel words a filled middle step "Ready to continue" (panel-review-view.js)
  if (answer.answer === 'blocked') decide('fill', `the page is blocked after the fill: ${answer.blockedKind || 'overlay'}`, {host});   // the fill log and the smoke verdict read this line
}

// The look itself. -> {answered, pressed (the next step's button was pressed), sig (the page state it read)}.
async function lookOnce(tab, frameId, again, before, by) {
  const seen = {answered: false, pressed: false, sig: ''};
  if (before) {
    if (!(await before())) return seen;
    forgetJudged(tab.id);
  }
  const config = await settings();
  if (config.workerUrl && !config.workerUrl.startsWith('http://127.0.0.1')) return seen;   // your own Worker: no app to ask
  const background = await backgroundContext(tab.id);
  let {sketch, seal} = await settledSketch(tab, frameId, background?.mode);   // with the one control reader loaded first (judge-sketch.js)
  if (!sketch) return seen;
  sketch.onTop = await run(tab, frameId, onTop, [], 'MAIN') || null;   // what sits on top of the form, by structure (on-top.js)
  const sig = sigOf(sketch);
  seen.sig = sig;
  if (judged.get(tab.id) === sig) return seen;   // the page is as it was when it was judged: the flag stays as it is
  const silent = unanswered.get(tab.id);
  if (silent?.sig === sig && silent.n >= MAX_NO_ANSWER) return seen;   // asked enough times without an answer: the same page is not asked again
  let down = false;   // no reply at all: an HTTP error carries its status, so the app is there
  let answer = await apiFor(tab.id, config, '/extension/account-judge', {method: 'POST', body: JSON.stringify({phase: 'form', sketch, background})}).catch(error => { down = !error?.status; return null; });
  if (!answer?.answer) { await noAnswer(tab, frameId, sig, silent, down); return seen; }   // no AI or no answer: the panel keeps its own count
  unanswered.delete(tab.id);
  judged.set(tab.id, sig);
  seen.answered = true;
  ({answer, seal, sketch} = {seal, sketch, ...await settledVerdict(tab, frameId, config, background, {answer})});
  await showVerdict(tab, frameId, config, sketch, answer, by);
  if (await backgroundFormReady(tab, frameId, answer, seal)) return seen;
  // The site's own error about what was entered, on a phone number: it is typed again in another writing the AI names from the error text (format-retry.js, at most twice), then the page is judged anew.
  if (answer.answer === 'blocked' && answer.blockedKind === 'error' && await retryRefusedFormats(tab, frameId, config)) { setTimeout(() => { judged.delete(tab.id); askForm(tab, frameId, again).catch(() => {}); }, 2500); return seen; }
  if (answer.answer === 'blocked' && !again) setTimeout(() => { judged.delete(tab.id); askForm(tab, frameId, true).catch(() => {}); }, timing.recheckMs);
  seen.pressed = await pressNext(tab, frameId, answer, sig);   // a multi-step form's next step, when the person turned it on (next-step.js)
  if (seen.pressed) stepping.set(tab.id, {until: Date.now() + timing.stepMaxMs});   // set while `looking` is still held: no other look can slip between the press and the mark
  return seen;
}

// A fill that gave up on a REQUIRED control it can never settle (a suggest-only combobox whose list never offers a match) ends at the person, whatever the AI judge says or whether it answers
// (14 Oct 2026, the combo stall's required variant: the run had no end, "dead end: silent" fired 31 s after the fill): the same hand-off as the judge's needs_person (the page flag
// names the field, the silent clock ends). `trace`: the fill's own rows. -> the labels handed over. Guard: app-core/test/form-ready.test.js.
export async function handGivenUpToPerson(tab, frameId, trace) {
  const gaveUp = new Set(gaveUpOn(tab.id));
  const owed = [...new Set((trace || []).filter(row => row.required && row.outcome === 'left' && gaveUp.has(row.label)).map(row => String(row.label).replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (!owed.length) return [];
  let host = ''; try { host = new URL(tab.url).hostname; } catch { /* no address */ }
  decide('panel', 'a required field the fill gave up on: handed to the person', {host, left: owed.length, needs: owed[0].slice(0, 60)});
  endSilence(tab.id);
  await run(tab, frameId, flagAccount, [owed.slice(0, 3).join(', ')]);
  return owed;
}
