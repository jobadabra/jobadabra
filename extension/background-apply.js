// Background modes use the real extension fill/judge/submit watcher in an owned browser; a manual handoff ends only by the person: they answered a form's question in the app
// (a Full automation item then submits only on the Mac's permit, pressOnce) (answerHeld below, background-session.mjs resumeAfterAnswer), or did the page's check or sign-in themselves (check-passed.js).
import {handInField} from './hand-in-field.js';
import {createBackgroundSession} from './background-session.mjs';
import {parseMark, pageFingerprint, pageKey} from './tab-pages.js';
import {jobOf, sessionOf} from './tab-identity.js';
import {api, settings, planAnswers} from './flow.js';
import {isStopped, stopGeneration} from './stop-state.js';
import {automaticPress, siteCheckIn, submissionPage} from './background-submit.js';
import {checkOpen} from './check-over.js';
import {afterNone} from './check-second-look.js';
import {decide, logBoot} from './log.js';
import {heldAtSend} from './held-at-send.js';
import {formAfterAnswer, formNext, forgetJudged} from './form-ready.js';
import {allFactsSavedOf} from './triage-facts.js';
import {fillOne} from './fill-one.js';
import {permits} from './permit-wait-page.js';
import {createCheckPassed} from './check-passed.js';
import {msSinceOurMove} from './own-moves.js';
import {isCheckReason, saidAlready} from './check-wall.js';
import {setApply, WORKING} from './apply-state.js';
import {atWall} from './check-wall.js';
import {clearAnsweredNeed, clearCheckNeed, markCheck} from './page-mark.js';

let runner = null, watcher = () => {}, polling = null, reader = null;
const owned = () => (runner ||= createBackgroundSession({chrome, parseMark}));
globalThis.__jobPilottoBackgroundSessions = {reveal: (session, label, what, place) => owned().reveal(session, label, what, place), targetsFor: sessions => owned().targetsFor(sessions), closeSession: session => owned().closeSession(session),
  // The app asks for the alarm's ordinary poll now: a Jobs-check read it queued (lib/background-browser.js wake, 10 Nov 2026: reads waited 24-27 s for the 30 s report), and after its e2e clock moved.
  // The poll still checks ownership and every submit guard. Never gate it to e2e: every read would wait for the report again.
  answer: (session, answers, options) => answerHeld(session, answers, options), goOn: session => goOnAfterAnswer(session), checkLook: session => checks.look(session, {pressed: true}), checkTried: (session, options) => checks.tried(session, options), hold: sessions => holdSessions(sessions),
  poll: async () => {
    const config = await settings();
    if (polling) await polling;   // the alarm may already be running; its reply cannot acknowledge a new poll after the clock move
    if (await pollBackgroundApply(config) !== true) throw new Error('The owned extension poll was refused');
    return true;
  }};
const request = async (context, payload) => api(await settings(), '/extension/background-apply', {method: 'POST', body: JSON.stringify({owner: context.owner, session: context.session, ...payload})});
const script = (tabId, frameId, func, args = []) => chrome.scripting.executeScript({target: {tabId, frameIds: [frameId ?? 0]}, world: 'MAIN', func, args}).then(rows => rows?.[0]?.result);
// The extension's own world, where page/submit-press.js (the press floor and the mark of its own presses) lives: the press itself runs here (background-submit.js automaticPress).
const own = (tabId, frameId, func, args = []) => chrome.scripting.executeScript({target: {tabId, frameIds: [frameId ?? 0]}, func, args}).then(rows => rows?.[0]?.result);

// The drawer's answers that went in clear what the form waited for; a place picked there also answers the permit question held for it (A157, permit-wait.js).
async function afterAnswers(tabId, done) {
  const labels = done.filter(each => each.ok).map(each => each.label);
  await clearAnsweredNeed(tabId, labels);
  if (labels.length) await permits.again({id: tabId, url: (await chrome.tabs.get(tabId).catch(() => null))?.url || ''}).catch(() => {});
}

/**
 * Continue filling on a held form (owner, 18 Dec 2026, via coordinator 27: "fill only the newly answered fields into that same page"): each answer the person gave in the app goes into
 * its one named field of this session's owned tab, by the extension's own fill (fill-one.js). `answers`: [{label, value}], at most 30. Never presses anything.
 * An agreement the person ticked in the drawer is {label, key, tick, text} (tickHeld), the options they picked of a several-choice question {label, key, picks} (pickHeld). `more`: something is still asked, so the page stays stopped as the hand-over left it.
 * -> [{label, found, ok, armed}] in the same order (found: false when the label names no field or more than one).
 */
async function answerHeld(session, answers, {more = false} = {}) {
  const list = Array.isArray(answers) ? answers : [], refused = () => list.map(each => ({label: String(each?.label || ''), found: false, ok: false, armed: false}));
  // Codex on #4935: the hand-over stopped the page (backgroundChallenge sets its stop flag, so the page's fill refuses). Only a question hand-over the answer may lift lets the field's own
  // document take it; a Stop, a bot check or a press stays stopped (a Full automation question goes on: owner, 19 Dec 2026). If any answer did not go in, every frame is stopped again, as the hand-over left it.
  if (isStopped() || !(await owned().mayAnswer(session))) return refused();
  const done = [], opened = new Set();
  let tabId = 0, whole = false;
  try {
    for (const each of (Array.isArray(answers) ? answers : []).slice(0, 30)) {   // the app refuses more than 30 whole (desktop/lib/held-answer.js ANSWERS_MAX)
      const label = String(each?.label || '').slice(0, 1000), value = String(each?.value || '');   // the app refuses an answer past 4000 characters whole (desktop/lib/held-answer.js ANSWER_MAX)
      const press = personsPress(session, each, label);   // a tick, picks or one option: the person's own press, never a typed value
      if (press) { done.push(await press); continue; }
      if (value.length > 4000) { done.push({label, found: false, ok: false, armed: false}); continue; }
      const at = label && value ? await owned().fieldIn(session, label) : null;
      if (!at) { done.push({label, found: false, ok: false, armed: false}); continue; }
      tabId = at.tabId;
      if (!opened.has(at.documentId)) { opened.add(at.documentId); await pageGo({tabId: at.tabId, documentIds: [at.documentId]}); }
      const result = await fillOne({tabId: at.tabId, target: {tabId: at.tabId, documentIds: [at.documentId]}, top: at.frameId === 0, label: at.label || label, value, person: true, expires: Date.now() + 60000});
      done.push(landedAs(label, result));
    }
    whole = done.length > 0 && done.every(each => each.ok);
    if (tabId) await afterAnswers(tabId, done);
  } finally { if (tabId && (more || !whole)) await pageHold(tabId); }   // also when a write threw: an opened page is never left running for the person's next answer
  return done;
}
/** What a typed answer came to on the page, as the app is told: what the list took for it, and the box its words belong in (A243, A244). */
const landedAs = (label, result) => ({label, found: true, ok: !!result.ok, armed: !!result.armed, ...(result.chose ? {pick: result.pick, chose: String(result.chose).slice(0, 200)} : {}), ...(result.details ? {details: result.details} : {})});
/** The person's own press in the drawer for one answer: a tick (tickHeld), picks (pickHeld) or one option of an agreement (chooseHeld) -> its promise, or null for a typed value. */
function personsPress(session, each, label) {
  const key = String(each?.key || '');
  if (typeof each?.tick === 'boolean') return tickHeld(session, {key, label, text: String(each.text || ''), tick: each.tick});
  if (Array.isArray(each?.picks)) return pickHeld(session, {key, label, picks: each.picks.map(String)});
  return typeof each?.choose === 'string' ? chooseHeld(session, {key, label, choose: each.choose, options: Array.isArray(each.options) ? each.options.map(String) : []}) : null;
}
/** The person's own tick of one agreement, in the one document that still shows exactly the text they read (page/tick-ask.js). It needs no page let go: the page's fill takes no part in it. */
async function tickHeld(session, ask) {
  const at = ask.label && ask.key && ask.text ? await owned().agreementIn(session, ask) : null, said = {label: ask.label, found: !!at, ok: false, armed: false};
  if (!at || isStopped()) return said;
  const [read] = await chrome.scripting.executeScript({target: {tabId: at.tabId, documentIds: [at.documentId]}, func: wanted => globalThis.__jobadabraTickAsk(wanted), args: [ask]}).catch(() => []);
  decide('fill', read?.result === true ? 'an agreement set as the person ticked it in the app' : 'an agreement the person ticked in the app did not hold on the page', {field: ask.label.slice(0, 60), tick: ask.tick});
  return {...said, ok: read?.result === true};
}
/** The option of an agreement the person pressed in the app, among the form's own options (page/tick-ask.js): their press, copied to this one page, never ours. */
async function chooseHeld(session, ask) {
  const at = ask.label && ask.key && ask.choose ? await owned().agreementIn(session, ask) : null, said = {label: ask.label, found: !!at, ok: false, armed: false};
  if (!at || isStopped()) return said;
  const [read] = await chrome.scripting.executeScript({target: {tabId: at.tabId, documentIds: [at.documentId]}, func: wanted => globalThis.__jobadabraChooseAsk(wanted), args: [ask]}).catch(() => []);
  decide('fill', read?.result === true ? 'an agreement option set as the person pressed it in the app' : 'an agreement option the person pressed in the app did not hold on the page', {field: ask.label.slice(0, 60)});
  return {...said, ok: read?.result === true};
}
/** The options the person picked of one several-choice question, set as the form names them, all or none (page/tick-ask.js). The page stays stopped, as for a tick. */
async function pickHeld(session, ask) {
  const at = ask.label && ask.key && ask.picks.length ? await owned().agreementIn(session, ask) : null, said = {label: ask.label, found: !!at, ok: false, armed: false};
  if (!at || isStopped()) return said;
  const [read] = await chrome.scripting.executeScript({target: {tabId: at.tabId, documentIds: [at.documentId]}, func: wanted => globalThis.__jobadabraPickAsk(wanted), args: [ask]}).catch(() => []);
  decide('fill', read?.result === true ? 'the options the person picked in the app are set' : 'the options the person picked in the app did not all hold on the page', {field: ask.label.slice(0, 60), picks: ask.picks.length});
  return {...said, ok: read?.result === true};
}
/** The page's own stop flag (page/fill.js refuses while it is set): cleared in one document for the person's answer, set again in every frame as a hand-over leaves it. */
const pageGo = target => chrome.scripting.executeScript({target, world: 'MAIN', func: () => { delete window.__jobadabraStopped; }}).catch(() => {});
const pageHold = tabId => chrome.scripting.executeScript({target: {tabId, allFrames: true}, world: 'MAIN', func: () => { window.__jobadabraStopped = true; }}).catch(() => {});
/** In the page: whether the field named `label` is an agreement, or any box to tick: only the person's own press ticks one (tickHeld). */
function isTick(label) {
  const panel = globalThis.__jobadabraPanelForm;
  return !!panel?.fields().some(field => panel.clean(field.label) === panel.clean(label) && (field.category === 'legal' || field.el?.type === 'checkbox' || field.el?.getAttribute?.('role') === 'checkbox'));
}
/** The answers the person gave in the app while a check stood (desktop/lib/after-check-answers.js), each into its one named field, once the check is passed and the page is let go. Never presses anything. -> the ones written. */
async function writeAfterCheck(session, answers) {
  const placed = [];
  for (const each of answers.slice(0, 30)) {
    const label = String(each?.label || '').slice(0, 1000), value = String(each?.value || '').slice(0, 4000);
    const at = label && value && !isStopped() ? await owned().fieldIn(session, label).catch(() => null) : null;
    if (!at) continue;
    const target = {tabId: at.tabId, documentIds: [at.documentId]};
    const [tick] = await chrome.scripting.executeScript({target, func: isTick, args: [at.label || label]}).catch(() => [{result: true}]);   // a page that cannot say is left alone
    if (tick?.result !== false) continue;
    const result = await fillOne({tabId: at.tabId, target, top: at.frameId === 0, label: at.label || label, value, person: true, expires: Date.now() + 60000}).catch(() => null);
    if (result?.ok) placed.push(each);
  }
  decide('apply', 'answers given during the check are filled in', {session, given: answers.length, placed: placed.length});
  return placed;
}
// The hand-overs that end the run: its page stops too, so a fill already running there ends at its next stage. Any other one keeps the page, so a question can be answered in place.
// Why (24 Dec 2026, seen live, via coordinator 27): after a lifted hold the page was as it had been judged, so nobody judged it again and the form stood in "filling"; `go` forgets that verdict, and the fresh look decides.
// The person's own step on a held page, a check or a sign-in (check-passed.js). `reader`: fill-flow.js's page readers, which imports this file, so it hands them over (initFillFlow).
const checks = createCheckPassed({sinceOurs: msSinceOurMove, owned, done: tabId => setApply(tabId, 'done'), go: async tabId => { forgetJudged(tabId); setApply(tabId, WORKING); await clearCheckNeed(tabId); await pageGo({tabId, allFrames: true}); }, write: writeAfterCheck, hold: async tabId => { setApply(tabId, 'your-turn'); await pageHold(tabId); }, reader: () => reader, judge: formAfterAnswer, jobOf, isStopped,
  tell: async (session, payload) => request({owner: (await chrome.storage.local.get('backgroundOwner')).backgroundOwner, session}, payload)});
/** fill-flow.js hands its page readers over ({askKind, readAgain}): it imports this file, so this file cannot import it. */
export function setBackgroundReader(parts) { reader = parts; }
const ENDS_RUN = new Set(['stopped', 'cancelled']);
async function holdPage(row) {
  await pageHold(row.tab);
  await owned().patch(row.session, {pageHeld: true});
}
/** The app stopped these sessions: each is handed over here and its page stops now, not at the app's next poll. -> how many this browser held. */
async function holdSessions(sessions) {
  let held = 0;
  for (const session of Array.isArray(sessions) ? sessions : []) {
    if (await holdOne(session).catch(error => { decide('apply', 'a stopped page could not be held now, the next poll does', {error: String(error?.message || error).slice(0, 120)}); return false; })) held++;   // one that fails never keeps the others filling
  }
  return held;
}
async function holdOne(session) {
  const row = await owned().inspect(session);
  if (!row || row.attempt) return false;   // a Submit already pressed is never called back: its outcome is still watched
  await owned().requireManual(session, 'stopped');
  await holdPage(row);
  return true;
}
/**
 * After answerHeld, the run goes on: the hand-over is lifted (only a Background or Full automation form's question, background-session.mjs resumeAfterAnswer) and the page is judged afresh
 * (form-ready.js formAfterAnswer). -> true only when that fresh judge answered; otherwise the form is held again as the question it was, so the person can answer again.
 */
async function goOnAfterAnswer(session) {
  const row = await owned().inspect(session), tab = row ? await chrome.tabs.get(row.tab).catch(() => null) : null;
  if (!tab) return false;
  let lifted = false;
  const lift = async () => {
    lifted = !isStopped() && await owned().resumeAfterAnswer(session);
    if (lifted) await pageGo({tabId: tab.id, allFrames: true});   // the hand-over is lifted: the whole page goes on, as after the person's own restart (stop.js startedPage)
    return lifted;
  };
  if (await formAfterAnswer(tab, row.frameId || 0, lift).catch(() => false)) return true;
  if (lifted) await owned().requireManual(session, row.manualReason);
  await pageHold(tab.id);   // not taken back, or not judged: the page stays stopped, as the hand-over left it
  return false;
}

/** Attach the existing submit watcher; automatic clicks arm it explicitly and never impersonate a human submit message. */
export function setBackgroundWatcher(fn) { watcher = fn; }
/** Identify only a commanded background tab in the dedicated browser; return null in the person's ordinary extension. */
export async function backgroundContext(tabId) {
  if (!globalThis.chrome?.storage?.local?.get) return null;
  const {backgroundOwner: owner} = await chrome.storage.local.get('backgroundOwner').catch(() => ({}));
  if (!owner) return null;
  const session = await sessionOf(tabId), row = session && await owned().inspect(session);
  return row ? {session, owner, mode: row.mode || '', attempt: row.attempt || '', manual: row.manualRequired === true} : null;
}
/** A per-job handoff never resumes through a reload or a changed mode; a check the person solved goes on only through check-passed.js. Ordinary mode 1 keeps its existing behavior. */
export async function backgroundMayFill(tabId) {
  // Why (#3711, 10 Nov 2026): the LinkedIn read's own hidden browser has no backgroundOwner (it must never claim a queued application), and with no owner a worker
  // fills like the person's own extension. backgroundReadsOnly (lib/background-browser.js claims: false) marks a browser that reads pages and never fills or submits.
  if (globalThis.chrome?.storage?.local?.get && (await chrome.storage.local.get('backgroundReadsOnly')).backgroundReadsOnly) return false;
  const context = await backgroundContext(tabId);
  if (!context) return !globalThis.chrome?.storage?.local?.get || !(await chrome.storage.local.get('backgroundOwner')).backgroundOwner;
  return owned().mayContinue(context.session);
}
/** The panel's "Check again" or "Fill again" on an application held at a site's check: a look, and the fill goes on only if the check is behind them; nothing is typed behind one. -> false when the tab is not held at a check. */
export async function backgroundCheckAgain(tabId) {
  const context = await backgroundContext(tabId);
  if (!context || !atWall(await owned().inspect(context.session))) return false;
  await checks.look(context.session, {pressed: true});
  return true;
}
/** Classify a challenge from this application's actual journey, and hand off account pages before credential or form automation. */
export async function backgroundPage(tabId, role, botCheck, readBegan = 0) {   // readBegan: when the page read that judged it began (fill-flow-read.js)
  const context = await backgroundContext(tabId);
  if (!context || context.mode === 'read') return false;   // a triage read reports what it sees (backgroundRead); it never hands a page to the person
  if (botCheck) await checks.expire(context.session, tabId);
  const reason = await owned().observe(context.session, role, botCheck);
  const handed = reason ? await backgroundChallenge(tabId, reason, '', 0, false, readBegan) : false;
  if (handed && atWall(await owned().inspect(context.session))) await markCheck(tabId);   // only while still held at it: a late hand-over the person's pass overtook is dropped, and says nothing
  return handed;
}
const AFTER_WORDS = new Set(['form', 'unsent', 'moved', 'refused', 'spam', 'check_failed']);   // unsent: the form is still there and nothing left the page (submit-watch.js settleUnsent)
// Why (22 Dec 2026, CI and a forced order; still seen once after it, A200): a read of the check's page was still handing over when the person had passed it; the app counted "asked again" and refused every later pass.
// Such a late or repeated hand-over is dropped here, before it can stop the fill that goes on (`judged`, `readBegan`: only for the line that names the read, A200). -> true when dropped; else the row is held.
async function lateHandover(session, reason, began, judged, readBegan) {
  const row = await owned().inspect(session);
  // Why (22 Dec 2026, A200): which read holds a passed check again (the judge, the fill's first read, or a later step), and how long after the pass it began.
  if (isCheckReason(reason) && row?.resumedAt) decide('apply', 'check: a hand-over after a pass', {session, reason, by: judged ? 'judge' : readBegan ? 'first read' : 'other', readMsAfterPass: began - row.resumedAt});
  const dropped = saidAlready(row, reason) || (!await owned().requireManual(session, reason, isCheckReason(reason) ? began : 0) && isCheckReason(reason) && !!row);
  if (dropped) decide('apply', 'a late hand-over at a check was dropped', {session, reason});
  return dropped;
}
/** Persist a job's manual override before yielding; runtime challenges reveal its existing live form, while preflight goes to manual review. `afterPress` ('form' | 'moved' | 'refused' | 'spam'): only with an unknown outcome, what the page was after the press (A63/A65); anything else is sent as unknown. `readAt` is when the page was read, so a later read replaces an earlier one. `judged`: the filled form's judge named the check, not the page's first look. */
export async function backgroundChallenge(tabId, reason = 'captcha_runtime', afterPress = '', readAt = 0, judged = false, readBegan = 0, missing = [], press = 0) {   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
  // Why (22 Dec 2026, main red, run 50911593582, via coordinator 27): a page read begun while the check stood answered after the person's pass; timed from here, it held the passed page again.
  const began = readBegan > 0 ? Math.min(readBegan, Date.now()) : Date.now();   // `readBegan`: when the read that saw this began; else now, before any wait: a pass during one of them overtakes this hand-over
  const context = await backgroundContext(tabId);
  if (!context || context.mode === 'read') return false;   // a triage read reports what it sees, whoever asks for the hand-over: the panel's password-box message came first on a sign-in page and silenced the read (13 Dec 2026)
  if (await lateHandover(context.session, reason, began, judged, readBegan)) return true;
  await chrome.scripting.executeScript({target: {tabId, allFrames: true}, world: 'MAIN', func: () => { window.__jobadabraStopped = true; }}).catch(() => {});
  // Why (21 Dec 2026, check-goes-on.test.mjs): a check or sign-in page never got a verdict, so the fill's dim stayed and dropped the person's own clicks there: they could not do the check in the app.
  setApply(tabId, 'your-turn');
  const seen = await checks.held(context.session, tabId, judged);
  // The page that showed the sign-in, so the app can tell LinkedIn's own (the person's session ran out) from a wall on the job's site (lib/easy-apply-batch.js wallReason).
  const page = reason === 'sign_in_required' ? await chrome.tabs.get(tabId).then(tab => tab?.url || '', () => '') : '';   // words-ok: our own hand-off reason id, not page knowledge
  // Which post this is and the worker's run, for the app's line about one that arrives after a pass (A200); nothing is decided from them.
  const told = await request(context, {action: 'manual', reason, post: judged ? 'judge' : readBegan ? 'first read' : 'background', run: logBoot, ...seen, ...afterNone(context.session, Date.now(), isCheckReason(reason)), ...(page ? {page} : {}), ...(reason === 'submission_outcome_unknown' ? {...(AFTER_WORDS.has(afterPress) ? {afterPress} : {}), ...(missing.length ? {missing, press} : {}), ...(readAt ? {readAt} : {})} : {})}).catch(() => null);
  if (told?.ok) await owned().patch(context.session, {told: true});
  if (told?.ok && missing.length) await owned().refusedByPage(context.session);   // the app holds it as a question again: the person's answer may lift it
  const row = await owned().inspect(context.session);
  if (reason !== 'captcha_preflight' && !row.revealedAt) await owned().reveal(context.session);   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
  return true;
}
/** Tells the app which step a triage read is on (opened, looking, pressing; judging, planning) so the Jobs dialog and the app log can say where the time goes; never fails the read. -> false when the app gave this read up meanwhile. */
const readStep = (context, step) => stepSaid(context, step).then(answer => answer?.over !== true);
const stepSaid = (context, step) => request(context, {action: 'triage-step', step}).catch(() => null);
/** Tell the app what a triage read saw, then close its tab: the page is never typed into and never shown to the person. */
async function reportRead(context, found) {
  await request(context, {action: 'triage-read', ...found}).catch(() => null);
  await owned().closeSession(context.session).catch(() => false);
}
/**
 * The light triage read (extension/triage-look.js): when this tab is a read, runs `look` (the page's verdict), reports it and closes the tab. Returns true when this tab is a read (the flow ends here), false for every other tab.
 * Takes the tab and a function that looks at the page; a look that throws is reported unreadable, so the app never waits out its timeout for a page that broke the look; a look that returns null reports nothing.
 */
export async function backgroundLook(tab, look) {
  const context = await backgroundContext(tab.id);
  if (context?.mode !== 'read') return false;
  const said = stepSaid(context, 'looking');   // Why (8 Nov 2026, owner: "almost no live updates"): each page a read looks at, and its Apply press (`told`), reach the dialog and the app's log; the answer says whether this look is for a check too
  const limited = async () => (await said)?.look === true;   // the app wants a new look for a check on this one (limit-look.js)
  const found = await Promise.resolve().then(() => look(step => readStep(context, step), limited)).catch(() => ({unreadable: true, why: 'unreadable'}));
  if (found) await reportRead(context, found);   // null: the tab moved on, the page it moved to reports (extension/triage-look.js)
  return true;
}
/**
 * A triage read's stop before the fill: a bot check is reported at once; a page that is neither a form nor an account page is reported as unreadable; a form or an account page goes to the
 * judge, whose answer comes back through backgroundFormReady. Takes the tab and the flow's step; returns true when this tab is a read (the flow ends here), false for every other tab.
 */
export async function backgroundRead(tab, step) {
  const context = await backgroundContext(tab.id);
  if (context?.mode !== 'read') return false;
  if (step.kind?.botCheck === true) await reportRead(context, {botCheck: true});
  else if (step.role !== 'form' && step.role !== 'account') await reportRead(context, {unreadable: true});
  else { forgetJudged(tab.id); readStep(context, 'judging'); await formNext(tab, 0, 'read'); }
  return true;
}
/** Opens one job the app handed over; a session that could not open goes back to the person, and a read that could not open is reported unreadable. */
async function startCommand(owner, command) {
  const read = command.mode === 'read';
  // Why (2026-10-30, triage read C2a): an earlier read that timed out leaves its tab open; the next read closes it before its own starts.
  if (read) for (const row of Object.values(await owned().all())) if (row.mode === 'read' && row.session !== command.session) await owned().closeSession(row.session).catch(() => false);
  const launch = await checks.start(command);
  if (!launch) return;
  if (launch.ok && read) readStep({owner, session: command.session}, 'opened');   // Why (13 Dec 2026): the app could not tell a tab that came late from a page that does not answer
  if (!launch.ok) await request({owner, session: command.session}, read ? {action: 'triage-read', unreadable: true, opened: false} : {action: 'manual', reason: launch.reason || 'browser_session_unavailable', detail: String(launch.error || '').slice(0, 120)});   // why it could not open, for the app's log (coordinator 27, 21 Dec 2026)
}
/** Poll only from the app-owned browser; the server claims every queued job up to 10 at once (each in its own window) and repeated polls reuse each job's marked tab. */
export function pollBackgroundApply(config) {
  if (polling) return polling;
  polling = (async () => {
    const {backgroundOwner: owner} = await chrome.storage.local.get('backgroundOwner').catch(() => ({}));
    if (!owner) return false;
    const asked = Date.now(), result = await api(config, '/extension/background-apply', {method: 'POST', body: JSON.stringify({action: 'poll', owner})});
    if (result?.ok !== true) return false;
    for (const command of result.jobs || []) await startCommand(owner, command);
    for (const end of result.closes || []) await owned().closeSession(end.session).catch(() => false);   // a read the app ended without a report (Cancel, a timeout, #2624)
    for (const handoff of result.handoffs || []) {
      const row = await owned().inspect(handoff.session);
      // A step of the person's that took this form back after `asked` overtook the app's answer. Judged inside the rows' queue: a pass landing after the read above was undone, and its form stayed held (A223).
      if (!row || !await owned().requireManual(handoff.session, handoff.reason, asked)) continue;
      if (ENDS_RUN.has(handoff.reason) && !row.pageHeld) await holdPage(row);
      if (handoff.reveal && !row.revealedAt) await owned().reveal(handoff.session);
      checks.look(handoff.session).catch(() => decide('apply', 'the page after a check could not be looked at', {session: handoff.session}));   // not awaited: an AI look must not hold the poll
    }
    for (const check of result.checks || []) {
      const row = await owned().inspect(check.session);
      if (!row || row.manualRequired || row.attempt || isStopped()) continue;
      const tab = await chrome.tabs.get(row.tab).catch(() => null);
      if (!tab) continue;
      if (await handInField(tab.id, row.frameId)) { await api(config, '/extension/background-apply', {method: 'POST', body: JSON.stringify({action: 'typing', owner, session: check.session})}); continue; }
      forgetJudged(tab.id); await formNext(tab, row.frameId || 0, 'resume');
    }
    return true;
  })().finally(() => { polling = null; });
  return polling;
}
/** Why the press must not go now, as the hand-off reason id, or '' when it may: the tab is gone, a stop was asked, the tab moved to another address, or a manual override was set. */
async function pressRefusal(tab, session, generation) {
  const live = await chrome.tabs.get(tab.id).catch(() => null);
  if (!live) return 'page_unavailable';
  if (isStopped() || stopGeneration() !== generation) return 'stopped';
  if (pageKey(live.url) !== pageKey(tab.url)) return 'page_moved';
  return (await owned().inspect(session))?.manualRequired === true ? 'needs_user' : '';
}
/** What held the page back, for the log: the gate's own reason names and why a file is not in, never a page word. */
const heldWhy = ({held, fileWhy, send, incomplete}) => ({...(send ? {send} : {}), ...(incomplete?.length ? {incomplete: incomplete.join(' ')} : {}), ...(held?.length ? {held: held.join(' ')} : {}), ...(fileWhy ? {file: fileWhy} : {})});
// The hand-over a judged form goes to before anything else is looked at: its open questions when a check was named by the judge alone (check-second-look.js questionsFirst), else the check the judge named; null for neither.
const handOverOf = answer => (answer.questionsFirst ? ['incomplete_or_uncertain'] : answer.botCheck ? ['captcha_runtime', '', 0, true] : null);   // words-ok: our own hand-off reason ids, not page knowledge
/** Accept the current server judgment, inspect the real form, then consume at most one persisted Full automation permit. */
export async function backgroundFormReady(tab, frameId, answer, seal) {
  const context = await backgroundContext(tab.id);
  if (!context) return false;
  if (context.mode === 'read') {
    let allFactsSaved = null;
    // Why (30 Oct 2026, owner): only a usable application form gets an answer plan; unknown, blocked, bot and account pages stay unknown.
    const fillable = ['ready', 'needs_person'].includes(answer.answer) && answer.botCheck === false && answer.loginWall === false && answer.accountCreation === false;   // words-ok: the judge's own flag names
    if (fillable) {
      readStep(context, 'planning');
      try { allFactsSaved = allFactsSavedOf(await planAnswers(tab, await settings())); }
      catch { /* a failed plan stays unknown; the read still reports and closes */ }
    }
    await reportRead(context, {botCheck: answer.botCheck, loginWall: answer.loginWall, accountCreation: answer.accountCreation, allFactsSaved});   // words-ok: the judge's own flag names
    return true;
  }
  const row = await owned().inspect(context.session);
  if (row.manualRequired || row.attempt || isStopped()) return true;
  // The frame first: a check solved there is judged again in that frame, not in the page around it (review on #5112).
  await owned().patch(context.session, {frameId: frameId || 0}).catch(() => {});   // a lost write never stops the hand-over below
  const handed = handOverOf(answer);
  if (handed) { await backgroundChallenge(tab.id, ...handed); return true; }
  if (!answer.background?.proof) { await backgroundChallenge(tab.id, 'judgment_unavailable'); return true; }
  const generation = stopGeneration();
  const inspected = await script(tab.id, frameId, submissionPage, ['inspect', {control: (answer.step === 'middle' ? answer.nextControl : answer.submitControl) || '', mode: context.mode, step: answer.step || ''}]).catch(() => null);
  if (!inspected) { await backgroundChallenge(tab.id, 'page_unavailable'); return true; }
  const pageCurrent = !!seal && seal === inspected.seal;
  const siteCheck = await own(tab.id, frameId, siteCheckIn).catch(() => null);   // the app never sends past an unsolved check, whatever the judge saw (A195)
  if (siteCheck === null) { await backgroundChallenge(tab.id, 'page_unavailable'); return true; }
  const typing = await handInField(tab.id, frameId);
  const permit = await request(context, {action: 'ready', typing, proof: answer.background.proof, requiredComplete: inspected.requiredComplete, factsOnly: inspected.factsOnly, safe: inspected.safe, pageCurrent, held: inspected.held, siteCheck});
  if (permit.manual) {
    // The evidence of a hand-back: which check held, and the judge's own number against the app's 0.9. No page word, answer or address.
    decide('fill', 'form handed back after the check', {reason: permit.reason || 'needs_user', answer: answer.answer, step: answer.step || '', confidence: answer.confidence ?? null, requiredComplete: inspected.requiredComplete, safe: inspected.safe, pageCurrent, ...heldWhy(inspected)});
    await backgroundChallenge(tab.id, permit.reason || 'needs_user'); return true;
  }
  if (permit.continue) return false; // the existing vetted Next flow runs only after persisting this step's evidence
  if (!permit.submit) { if (permit.review) await owned().patch(context.session, {reviewReady: true}); return true; }
  return pressOnce(tab, frameId, context, inspected, permit, generation);
}

/** The one automatic press for a granted permit: saved before the click, refused when the tab moved or a stop was asked, pressed once, then watched for the receipt. Always true: the page is ours either way. */
async function pressOnce(tab, frameId, context, inspected, permit, generation) {
  // Persist locally before the click too: a worker restart/lost reply can never consume this permit a second time.
  await owned().patch(context.session, {attempt: permit.attempt});
  // Why (2026-10-28, owner chose "compare what the click depends on" after the Full automation e2e: the AI sketch's field labels and required marks drift after a fill, and refused every press): the page must still
  // be the tab's own address and nobody asked to stop; the press itself (background-submit.js) then re-checks the value seal, the visible enabled Submit on top, the required fields and Stop. The same seal also binds the original judgment to this form.
  const held = heldAtSend(tab);   // read before the press and never waited for: a slow page cannot hold it back; kept only once the press went through
  const refusal = await pressRefusal(tab, context.session, generation);
  if (refusal) { await backgroundChallenge(tab.id, refusal); return true; }
  // Looked at before the press, as the panel does for the person's own: a widget already over the page never holds it (review on #5103).
  const over = await checkOpen(tab.id), at = Date.now();
  await chrome.storage.session.set({[`submit:${tab.id}`]: {at, url: pageKey(tab.url), fingerprint: pageFingerprint(inspected.snapshot), calls: 0, automation: true, attempt: permit.attempt, ...(over ? {overAtPress: true} : {})}});
  const tagged = await script(tab.id, frameId, submissionPage, ['press', {control: permit.control, seal: inspected.seal, mode: context.mode}]).catch(() => null);
  const pressed = tagged?.ready && !isStopped() && stopGeneration() === generation ? await own(tab.id, frameId, automaticPress, [tagged.token]).catch(() => null) : null;
  if (!pressed?.pressed) { await backgroundChallenge(tab.id, 'submit_not_pressed'); return true; }
  held.then(keep => keep());
  watcher(tab.id);
  return true;
}

/** Stop retires every owned application before a new worker or a human restart can resume an old submit. */
export async function stopBackgroundApply() {
  const {backgroundOwner: owner} = await chrome.storage.local.get('backgroundOwner');
  if (!owner) return;
  for (const row of Object.values(await owned().all())) {
    await owned().requireManual(row.session, 'stopped');
    await request({owner, session: row.session}, {action: 'manual', reason: 'stopped'}).catch(() => null);
  }
}
