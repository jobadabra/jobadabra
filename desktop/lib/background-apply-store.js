// Canonical per-application background state through the existing store interface; reserve a submit once before any browser click.
import {call as engineCall} from './store/engine.js';
import {KIT_SECTION, kitOf} from './store/kit-section.js';
import {randomUUID} from 'node:crypto';
import {canStart, STARTABLE_STAGES} from './apply-eligibility.js';
import {asSent} from './owed-sends.js';
import {backgroundWaitNow} from './background-apply-clock.js';
import {AUTO_DEFAULTS} from '../renderer/apply-settings-model.js';
import {kitAllows, linkedinAddress, proofOk, readableAddress, sendAllowedAt} from './submit-proof.js';   // the page's proof and kit eligibility, one definition with the cloud browser's Submit gate (ready-fill/submit-gate.js)
import {notePress, sendTurn} from './easy-apply-limits.js';
import {PRE_READY} from './update-apply-recovery.js';
import {log as appLog} from './log.js';
import {createPressLines} from './press-line.js';
import {createStoreLane} from './background-apply-lane.js';
import {createPressEvents, heldPress, RESERVED} from './background-press-events.js';
import {sendOwnerFor} from './send-owner.js';
import {createSendSteps} from './background-person-press.js';
import {BACKGROUND, lowerMode, maxOfReason, storedMax, WALL, whyOfHandoff, withMax} from '../renderer/max-automation.js';
import {createLift, limitWhy} from './lift-limit.js';
import {leftForPerson} from '../renderer/left-for-person.js';
import {wasReady} from '../renderer/ready-groups.js';
import {refillMode} from './refill-mode.js';
import {handoffReason, sentAtCheck, settleUnsure, unsureRestart} from './unsure-restore.js';
import {backgroundOnly, CONTINUES, continuesAfterRestart, noPress, olderRun, reopenedNow, keepsNeeds, reopeningEnded} from './background-continue.js';
import {handedWord, keptAfter, replacesWord, UNKNOWN} from './after-send.js';
import {namedRefusal, refusedState} from './named-refusal.js';
import {heldIn} from './background-apply-words.js';
import {checkAfter, stillAsked, wentOn, retried} from './check-resume.js';
import {isUnreadable, unreadableRun} from './run-unreadable.js';

export const BACKGROUND_SECTION = 'Background Apply';
// The reasons of the person's own buttons that take a form out of the hidden browser. Invariant: none of them ever replaces `submitting` (A34, 21 Dec 2026: "Open in my browser" during the press opened a second form to send).
const OPENED = new Set(['opened_in_browser', 'opened_in_window']), TAKES_AWAY = new Set([...OPENED, 'cancelled']);   // words-ok: our own hand-off reason ids
const FILL_ENDS = new Set(['incomplete_or_uncertain', 'captcha_runtime', 'captcha_preflight', 'judgment_unavailable', 'no_progress', 'no_form', 'kit_unread']);   // words-ok: our own hand-off reason ids. The app's own fill came to its end: no press, and not the person's word
const LET_GO_REASONS = new Set(['stopped', 'cancelled', 'not_sent']);   // the person let the form go: a later press report never turns it into a press
const TERMINAL = new Set(['manual_submit_required', 'needs_user_handoff', 'receipt_confirmed', 'submitting']);
// Why (10 Nov 2026, cs 4/4, owner: "Phased: A now"): an item the cloud holds can still press, so it is not TERMINAL (queue() still refuses another mode over it), but the Mac's own claim, ready, checkpoint and reserve never act on it.
const HELD = new Set([...TERMINAL, 'cloud']);
const AT_READY = new Set(['ready_for_review', 'waiting_to_submit']);   // the only states whose Send may wait for our site's answer (sendWaits)
const BEFORE_PRESS = new Set([...PRE_READY, 'ready_for_review', 'waiting_to_submit']);
// Why (18 Dec 2026, owner: "easily restorable in the final state" and "Wait at Ready"): a kept form reopens in Background for the person's Submit.
// Only for runs an older version queued: newer ones continue in their own mode (lib/background-continue.js; 19 Dec 2026, owner).
const RESTORE_MODES = new Set(['fill', 'auto']), RESTORE_STATES = new Set(['preflight', 'filling', 'ready_for_review', 'waiting_to_submit']);
// Why (coordinator 27, 18 Dec 2026, live on a Doctolib form: "This form was closed… Fill it again" on a form kept with its answers): a form the check handed to the person before any press
// (one question left: `incomplete_or_uncertain`) is the commonest form waiting for them, so it comes back too, refilled to stop at the same question. Never a bot check, a press or a press without a confirmation.
const KEPT_HANDOFFS = new Set(['incomplete_or_uncertain']);   // words-ok: our own hand-off reason id
const keptHandoff = state => state.state === 'needs_user_handoff' && KEPT_HANDOFFS.has(state.reason) && !state.attempt && !state.submittedAt && !state.notSentAt;
// Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026: two forms held for a captcha on 18 Dec, their pages gone after a restart): Fill it again ended nothing, so `queue` kept the
// held run and the button answered "This job already has an application session", its own. The person's Fill it again ends any hand-off with no press and no reserved press, except a
// Submit with no confirmation and a form taken to their browser or a Jobadabra window (always theirs), and a captcha or bot check whose page is still open (theirs to solve there): with the
// page gone nothing is left to settle, so it is filled again and stops at the check for them. Their "It was not sent" follows endedRun's own rule. Guard: test/unit/main/fill-again.test.js.
const ALWAYS_THEIRS = new Set(['submission_outcome_unknown', 'opened_in_browser', 'opened_in_window']), ON_ITS_PAGE = new Set(['captcha_runtime', 'bot_check_unknown']);   // words-ok: our own hand-off reason ids
const refillable = (state, pageGone) => HANDED_STATES.has(state.state) && state.manualOverride === true && noPress(state) && !ALWAYS_THEIRS.has(state.reason) && (pageGone || !ON_ITS_PAGE.has(state.reason));
// What lib/continue-application.js may carry on in its own session: a hand-off with no press, or a run the browser left behind. A stopped one goes on only by the person's own press (owner, 20 Dec 2026). Never one they cancelled or moved, nor one with no form to reach.
const NOT_CARRIED = new Set(['cancelled', 'mode_changed', 'posting_gone', 'no_form', 'not_sent']);   // words-ok: our own hand-off reason ids, not page knowledge
const mayCarryOn = (state, {pageGone = true} = {}) => !!state && RESTORE_MODES.has(state.mode) && noPress(state) && !NOT_CARRIED.has(state.reason) &&
  (refillable(state, pageGone) || (!state.manualOverride && RESTORE_STATES.has(state.state)));
const HANDED_STATES = new Set(['needs_user_handoff', 'manual_submit_required']);
const restorable = state => !!state && RESTORE_MODES.has(state.mode) && ((!state.manualOverride && RESTORE_STATES.has(state.state)) || keptHandoff(state));
// Why (19 Dec 2026, owner: "Yes, resume after updates (Recommended)"): an update may resume pre-ready work with its own batch confirmation. A fresh form proof and full wait still gate any automatic press.
const updateCanContinue = (state, stage) => !state.manualOverride && !state.readyAt && !state.reason && PRE_READY.has(state.state) &&
  !!state.chosenAt && (state.mode === 'fill' ? canStart(stage) : state.mode === 'auto' && !!state.autoConfirmedAt && STARTABLE_STAGES.includes(stage));
// The hand-offs that end a run with nothing left to settle: the person's Stop or Cancel, a quit before the press, a mode change, a page with no form to reach (8 Nov 2026), a posting that is gone, a fill that stood still. Applying again starts a new run.
// Every other reason stays with the person (a bot check, an unknown or reserved press, a form taken to their own browser, where they may have submitted it).
const FINISHED_REASONS = new Set(['stopped', 'cancelled', 'app_closed', 'app_updated', 'mode_changed', 'no_form', 'posting_gone', 'no_progress', 'filled_on_server', 'server_needs_you']);   // the last two: a form our server filled and never sent (lib/cloud-runs.js)   // words-ok: our own hand-off reason ids, not page knowledge
/** Pure: true when `state` is a hand-off that ended its run with nothing left to settle and no press reserved, so applying again starts a new run. */
export const finishedHandoff = state => state?.state === 'needs_user_handoff' && !state.attempt && FINISHED_REASONS.has(state.reason);
const readState = text => { try { const state = JSON.parse(text || '{}'); return state?.version === 1 ? state : null; } catch { return null; } };

/** Why a browser (`owner`) may not take the stored run `state` for `session`, as a fixed code, or '' when it may. */
function unclaimable(state, session, owner) {
  if (!owner) return 'no-browser';
  if (!state) return 'not-read';   // nothing stored, or a record that does not parse
  if (state.session !== session) return 'other-run';
  if (state.manualOverride) return 'handed-over';
  if (state.state === 'cloud') return 'in-cloud';
  return state.owner && state.owner !== owner ? 'other-browser' : '';
}

const UNREADABLE_RUN = Symbol('unreadable run');
const NO_APPLICATION = 'no_application';   // the code of `appOf`'s error: no Application record, so nothing can ever be written for the job
/** Build a serialized controller over Applications sections/events; failed store writes reject before any launch or submit is authorized. */
export function createBackgroundApplyStore(storage, {call = engineCall, now = backgroundWaitNow, realNow = Date.now, uuid = randomUUID, stopped = () => false, log = appLog, sendOwner = sendOwnerFor(storage), wait} = {}) {
  const pressLines = createPressLines({log, now: realNow});   // one line per Submit and per later result (A90)
  const lane = createStoreLane({now: realNow});   // at most 3 calls at once, the person's job first; what this app last wrote (`known`)
  const ask = (entity, method, args = {}) => lane.run(args, () => call(storage, entity, method, args));
  const appOf = async (url, known = false) => { const kept = known && lane.app(url); if (kept) return kept; const app = asSent(storage, await ask('applications', 'get', {url})); if (!app) throw Object.assign(new Error('This job has no Application record. Press Apply on it first.'), {code: NO_APPLICATION}); lane.noteApp(url, app); return app; };
  // One chain per Application record: each step reads a job's state and writes it back with no other step of that job between, while other jobs go on.
  // Why (owner's app.log, 18 Dec 2026, via coordinator 27): one chain for every job reopened the 7 kept forms one at a time (~8 s each, 56 s) and held the browser's poll 78 s behind them.
  // The record is looked up before the chain (a read; its id never changes); the state is read inside it. `reserve` also takes PRESS: the LinkedIn turn counts presses across jobs.
  const tails = new Map(), PRESS = Symbol('press');
  const chain = (keys, work) => {
    const before = Promise.all(keys.map(key => tails.get(key)));
    const result = before.then(work), done = result.catch(() => {});
    for (const key of keys) tails.set(key, done);
    done.then(() => { for (const key of keys) if (tails.get(key) === done) tails.delete(key); });
    return result;
  };
  /** The job's own chain (and `PRESS` when `press`): `work(app)` runs after every earlier step of that job, never beside one. */
  const serial = async (url, work, press = false, known = false) => { const app = await appOf(url, known); return chain(press ? [app.id, PRESS] : [app.id], () => work(app)); };
  /** A step of the app's own fill in Background: `work(app, known)` goes by what this app last wrote. Never for Full automation, a press, or what the person's word starts, moves or ends: those read the store.
   * `state: false`: only the job's record is remembered. A claim takes it so: until a browser holds the run, another computer with the same store may cancel it; after that it may not (handoff). */
  const step = async (url, work, {state = true} = {}) => {
    const app = lane.app(url);
    return app && lane.state(app.id)?.mode === 'fill' ? chain([app.id], () => work(app, state)) : serial(url, work);
  };
  const pressing = (url, work) => serial(url, work, true);   // a press permit: one at a time across jobs (the LinkedIn turn and its count)
  // The job's automation limit (renderer/max-automation.js), from its stored check, its own state and this run's memory. Every save carries it, so ending, requeueing or refilling a hand-off never drops it.
  // Why (19 Dec 2026, coordinator 27 on #4966): when both writes fail ("database is locked") the job in hand must still not send itself, and a limit that cannot be read is never "no limit"; this memory holds the cause too (24 Dec 2026): only a captcha's limit may be lifted (lift-limit.js).
  const lowered = new Map();   // Application id -> what set its limit
  const limited = (app, state) => lowered.has(app.id) || state?.maxAutomation === BACKGROUND || storedMax(app.apply_readiness) === BACKGROUND;
  const load = async (app, known = false) => {
    const kept = known === true && lane.state(app.id);
    if (kept) return kept;
    lane.forget(app.id);   // also when what comes back cannot be read: no later step goes by the older one
    const text = await ask('applications', 'section', {app_id: app.id, name: BACKGROUND_SECTION});
    const state = readState(text);
    // Why (21 Dec 2026, seen live): a text that cannot be read counted as "no run", so the job could never go on and a new application could start beside it. It stops every step but the person's Cancel (cancelUnread), and its cause stays unknown, so no look lifts it.
    if (!state && String(text || '').trim()) { lowered.set(app.id, ''); throw unreadableRun(app.id, String(text).length, {log}); }
    lane.noteState(app.id, state);
    return state;
  };
  // `held` (why the page check held the form, background-apply-words.js heldWords) is true of the form as it was last judged. Kept or dropped here, in the one write (heldIn): a hand-over keeps it, and a ready
  // Background form keeps its file hold until it is judged again; any state that moves on (a restart, a refill, an answer, Stop, a press) drops it, or a row would ask about files that are attached by now.
  const heldOnly = ({held, afterPress, afterAt, sendWaits, ...state}) => ({...state, ...(sendWaits && AT_READY.has(state.state) ? {sendWaits} : {}), ...heldIn({...state, held}), ...keptAfter(state, {afterPress, afterAt})});   // the after-Send fields live as after-send.js says
  const save = async (app, given) => { const next = reopeningEnded(heldOnly(given)), state = limited(app, next) ? {...next, maxAutomation: BACKGROUND, maxWhy: limitWhy(app, next, lowered.get(app.id))} : next; lane.forget(app.id); await ask('applications', 'set_section', {app_id: app.id, name: BACKGROUND_SECTION, markdown: JSON.stringify(state)}); lane.noteState(app.id, state); pressLines.saved(app, state); sendOwner.saved(app.url, state); return state; };
  const own = (state, session, owner) => !!state && state.session === session && state.owner === owner;
  // Why (19 Dec 2026, owner: "Yes, with these changes"; ae: set it when the captcha is seen, not from the final state): a CAPTCHA met during a fill lowers the job to Background, until a new look at its form finds none (24 Dec 2026, lift-limit.js); a sign-in wall does for good.
  // The limit goes on the hand-off itself (`manual`; that write rejects when it fails) and on the stored check the rows read. A failed write of the check is logged, and queue() reads the
  // hand-off too and writes the check again (review of #4966: a swallowed failure left the job able to send itself). A failed read writes nothing: an old copy would undo a newer check.
  const markBackground = async (app, why) => {
    try {
      const fresh = await ask('applications', 'get', {url: app.url});
      if (!fresh) throw new Error('no Application record');
      await ask('applications', 'update', {app_id: app.id, fields: {apply_readiness: withMax(fresh.apply_readiness, BACKGROUND, why)}});
    } catch (error) { log('apply', 'background: the job\'s automation limit was not stored on its check; its hand-off keeps it', {app: app.id, error: String(error?.message || error).slice(0, 200)}); }
  };
  const manual = async (app, state, asked) => {
    const reason = handoffReason(state, asked), lowers = maxOfReason(reason) === BACKGROUND;
    if (lowers && (!lowered.has(app.id) || whyOfHandoff(reason) === WALL)) lowered.set(app.id, whyOfHandoff(reason));
    try {
      return await save(app, {...state, ...checkAfter(state, reason), state: reason.startsWith('captcha_') ? 'manual_submit_required' : 'needs_user_handoff', manualOverride: true, reason, handoffAt: now(), ...(state.readyToSendAt && leftForPerson(reason) ? {readyToSendAt: 0} : {})});   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
    } finally { if (lowers && (storedMax(app.apply_readiness) !== BACKGROUND || whyOfHandoff(reason) === WALL)) await markBackground(app, whyOfHandoff(reason)); }
  };
  const {reserveFor, reserveBehind, reserveMissing, reserveSent, pressedInChrome, pressRefused, openPress, hasReservation} = createPressEvents({ask, serial, realNow, pressLines, sendOwner, wait, log, load});
  const {personPress, autoPermit} = createSendSteps({serial, front: lane.front, load, save, manual, reserveFor, reserveBehind, sendOwner, now, realNow, uuid});
  /** The stored run. `known`: what this app last wrote of it will do (nothing is decided on it). */
  async function read(url, {known = false} = {}) { return load(await appOf(url, known), known); }
  // Whether the run the store holds for this job ended without an answer (Stop, Cancel, a quit or an update before the press) and starts afresh when the person applies again, in ANY mode.
  // Why (7 Nov 2026, owner's HYPE session): only the hidden-browser path asked; Apply in Chrome reopened a tab into the ended run's session, so one card showed two truths. One rule, asked by both.
  // A Stop after the reservation keeps no attempt on the state (it saves the state from before it), so the reservation events are read too.
  async function endedRun(app, old) {
    if (old?.notSentAt) return old.reason === 'not_sent' || finishedHandoff(old);   // its one press is settled by the person (notSent): that reservation no longer holds the job
    return !!old && finishedHandoff(old) && !await hasReservation(app);
  }
  /** -> whether the run held for this job's address ended without an answer, so a new application starts afresh (never a CAPTCHA or an unknown-submit hand-off, which stay with the person). */
  async function ended(url) {
    return serial(url, async app => endedRun(app, await load(app)));
  }
  /** `held(session)`: whether this app still has that session's card; without it (the cloud's path) a stored run is always taken as live. */
  async function queue(url, session, mode, config, held = null) {
    if (!['fill', 'auto'].includes(mode)) throw new Error('Unknown background Apply mode');
    return serial(url, async app => {
      let old = await load(app);
      // Why (13 Dec 2026, live test): a form filled in an earlier run of the app, whose session is gone (a new install, another computer, a cleared list), still read "ready for review" here. The start-up sweep hands over only
      // the sessions it has, so Apply said "Started", filled nothing and showed a closed page. Nothing was pressed: that run ended with its browser, as after a quit, and the job starts afresh below.
      if (held && old && !old.manualOverride && BEFORE_PRESS.has(old.state) && !held(old.session)) old = await manual(app, old, 'app_closed');   // words-ok: our own hand-off reason id, not page knowledge
      // Why (2026-10-27, owner; 5 Nov 2026, owner's screenshot): reapplying or changing modes never resets a job's CAPTCHA or unknown-submit handoff (7 Nov 2026, #3363: except a live Full automation item that could still press, refused for another mode below); any other finished
      // hand-off (Stop, Cancel, a quit or update before the press) starts a new run, or the job came back as "Needs you · Try again" in its old mode and never launched.
      // The test itself is `endedRun` above, shared with Apply in Chrome (7 Nov 2026), so both modes treat an ended run the same way.
      // Why (13 Dec 2026, owner's run): Submit was pressed here once and the person found that nothing arrived. The form may be filled again; no automatic press follows, from this computer or our servers.
      if (old?.notSentAt && mode === 'auto') throw Object.assign(new Error('Submit was already pressed for this job once. Choose Background automation for it, then press Submit yourself.'), {code: 'NOT_ELIGIBLE'});
      if (old && !(await endedRun(app, old))) {
        // Why (7 Nov 2026, #3363, code review): a live Full automation item that can still press is not answered for a batch naming another mode: it would submit while the new batch says Fill. Refused, the person stops it first. One already handed over (CAPTCHA, Stop) or ended presses nothing, so it is returned as before.
        if (old.mode === 'auto' && mode !== 'auto' && !old.manualOverride && !TERMINAL.has(old.state)) throw Object.assign(new Error('This job is already queued for Full automation. Stop or cancel it in Sessions first.'), {code: 'LIVE_AUTO'});
        return old;
      }
      if (!(mode === 'auto' ? STARTABLE_STAGES.includes(app.stage) : canStart(app.stage))) throw Object.assign(new Error('This job is not eligible to start another application.'), {code: 'NOT_ELIGIBLE'});   // the picker's rule too (lib/apply-eligibility.js); Full automation is as strict as its submit gate: a job with no stage never queues
      if (!config?.chosenAt || config.mode !== mode) throw new Error('Confirm this Apply mode in Settings first.');
      // Why (19 Dec 2026, owner: "A job runs at the lower of the batch's pick and its own max"): a job kept at Background (renderer/max-automation.js) is filled, never sent, under a Full automation pick.
      const kept = limited(app, old);
      if (kept && storedMax(app.apply_readiness) !== BACKGROUND) await markBackground(app, limitWhy(app, old, lowered.get(app.id)));   // an earlier write of the check failed: the hand-off still says it
      const run = kept ? lowerMode(mode, BACKGROUND) : mode;
      return save(app, {version: 1, continues: CONTINUES, session, mode: run, ...(kept ? {maxAutomation: BACKGROUND} : {}), ...(old?.notSentAt ? {notSentAt: old.notSentAt} : {}), ...(run === 'fill' && config.readyToSendAt ? {readyToSendAt: config.readyToSendAt} : {}), chosenAt: config.chosenAt, allowIneligible: config.allowIneligible === true, ...(run === 'auto' ? {autoConfirmedAt: config.autoConfirmedAt || '', linkedinConfirmedAt: config.linkedinConfirmedAt || ''} : {}), state: 'queued', owner: '', manualOverride: false, queuedAt: realNow()});   // Why (7 Nov 2026, owner, #3363; 14 Nov 2026, plan 4b-1): a batch keeps its confirmation, its LinkedIn yes and its eligibility choice on its item, and (13 Dec 2026) the person's "It was not sent", so no later run sends it by itself; and (owner, 18 Dec 2026, "Only forward") a Ready to send form filled again keeps its Ready stamp, so it stays in Ready to send; and (owner, 19 Dec 2026) a job kept at Background runs as Background under a Full automation pick, carrying no Full automation confirmation; and (owner, 19 Dec 2026, "Yes, always continue (Recommended)") `continues` lets a restart go on with it (lib/background-continue.js).
    });
  }
  async function claim(url, session, owner, at = now()) {   // `at`: the poll's own time, one for all it hands out together
    return step(url, async (app, known) => {
      const state = await load(app, known);
      const why = unclaimable(state, session, owner);
      if (why) return {ok: false, why};
      if (state.state !== 'queued') return own(state, session, owner) ? {ok: true, state} : {ok: false, why: 'not-owned', state};
      const next = await save(app, {...state, owner, state: 'preflight', launchedAt: at});
      sendOwner.hold(url);   // taken as the fill starts, so our server does not start it too; the fill never waits for it
      return {ok: true, state: next};
    }, {state: false});
  }
  // The person's Cancel of a run that cannot be read: a new record in its place, so they can apply again. One whose Submit may have been pressed asks "did it go?" instead.
  const cancelUnread = async (app, session) => manual(app, {version: 1, continues: CONTINUES, session, mode: 'fill', chosenAt: '', owner: '', queuedAt: now()}, await hasReservation(app) || await openPress(app) ? UNKNOWN : 'cancelled');   // words-ok: our own hand-off reason id, not page knowledge
  // Why (21 Dec 2026, owner via coordinator 27, A63/A65, A88): the page's word after a press reaches a form already handed over as unknown (a quit came first), and a later read replaces it; never over a reason that is not unknown (after-send.js).
  const settleHandoff = (app, state, {reason, ends, stopSource, afterPress, readAt}) => {
    if (replacesWord(state, reason, afterPress, readAt)) return manual(app, {...state, afterPress, afterAt: readAt || state.afterAt}, UNKNOWN);
    return state.manualOverride && !ends ? state : manual(app, {...state, stopSource, afterPress: handedWord(state, reason, afterPress, readAt), afterAt: readAt || state.afterAt}, String(reason).slice(0, 80));   // stopSource: who or what stopped it (user, browser, refill, unknown), for the row's words
  };
  const takeRefusal = async (app, state, session, missing) => { const attempt = state.attempt || state.refusedPress || uuid(); if (!await hasReservation(app)) await reserveFor(app, session, attempt, 'Your Submit on the page'); return save(app, refusedState(state, {missing, attempt, at: now(), realAt: realNow()})); };
  // A prepared window move holds this application's turn until its destination confirms the handoff.
  async function handoff(url, session, owner, reason = 'needs_user', prepare, stopSource = '', afterPress = '', readAt = 0, missing = []) {
    const ownStep = !prepare && FILL_ENDS.has(reason);
    return (ownStep ? step : serial)(url, async (app, known) => {
      const state = await load(app, known).catch(error => { if (isUnreadable(error)) return UNREADABLE_RUN; throw error; });
      if (state === UNREADABLE_RUN) return reason === 'cancelled' ? cancelUnread(app, session) : {ok: false, why: 'unreadable'};   // words-ok: our own hand-off reason id, not page knowledge
      if (!state || state.session !== session || state.state === 'receipt_confirmed') return {ok: false};
      if (TAKES_AWAY.has(reason) && state.state === 'submitting' || OPENED.has(reason) && state.state === 'cloud') return {ok: false, why: 'sending'};
      if (OPENED.has(reason) && state.reason === UNKNOWN) return {ok: false, why: 'unsure'};
      // Why (14 Dec 2026, live check): a job already handed over (a bot check, an unsure fill) kept that reason when the person cancelled it, and after a restart the Cancel was refused for another browser's id, so it could never
      // be applied to again. Their Cancel ends it, whichever browser ran it; a press that may have arrived does not end.
      const ends = reason === 'cancelled' && state.manualOverride && !state.attempt && state.reason !== 'submission_outcome_unknown';   // words-ok: our own hand-off reason ids, not page knowledge
      // Why (2026-10-28, bot review #2324): a queued job has no owner yet, and Stop or a mode change must still hand it over, or a later poll fills what the person stopped. Another browser's job is not ours to hand over, except at the person's own
      // Cancel, and at their "Open in my browser" (21 Dec 2026, A34): the browser that held it before a restart is gone, and handOver went on over this refusal until its answer was heeded.
      if (state.owner && state.owner !== owner && !ends && !(OPENED.has(reason) && !prepare)) return {ok: false};
      if (prepare && (!noPress(state) || state.state === 'submitting' || state.state === 'cloud' || state.reason === 'submission_outcome_unknown' || !await prepare())) return {ok: false};
      if (namedRefusal(state, {reason, afterPress, missing})) return takeRefusal(app, state, session, missing);
      // Why (19 Dec 2026, ae's journey run 14, via 27): on a form the check handed back, the person's press of the page's own Submit in the live view with no receipt came as
      // submission_outcome_unknown and was dropped here, so it read "incomplete" and could be filled again. Only that reason upgrades a held form, never a stopped or cancelled one or one already pressed.
      if (reason === UNKNOWN && state.manualOverride && !state.attempt && !LET_GO_REASONS.has(state.reason) && state.reason !== UNKNOWN) {
        const attempt = uuid();
        await reserveFor(app, session, attempt, 'Your Submit on the page');
        return manual(app, {...state, attempt, submittedAt: now(), humanPressAt: realNow(), afterPress, afterAt: readAt}, UNKNOWN);   // the page's word comes with the person's own press too (Codex on #5087)
      }
      return settleHandoff(app, state, {reason, ends, stopSource, afterPress, readAt});
    });
  }
  async function ready(url, session, owner, proof) {
    return step(url, async (app, known) => {
      let state = await load(app, known);
      if (!own(state, session, owner)) return {ok: false};
      if (HELD.has(state.state)) return state;
      if (state.unsurePress) return manual(app, {...state, held: proof?.held}, UNKNOWN);   // a filled-again form with an unknown press is never Ready: the person says whether it went through
      if (state.mode === 'auto' && limited(app, state)) state = {...state, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: ''};   // limited after it was queued (a check, a CAPTCHA): it waits for the person's Submit
      if (!proofOk(proof, state.mode === 'auto')) return manual(app, {...state, held: proof?.held}, proof?.botCheck ? 'captcha_runtime' : 'incomplete_or_uncertain');   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
      const changed = state.signature !== proof.signature;
      // Why (owner, 18 Dec 2026, via coordinator 27, "Only forward": "something from 'Ready to send' can move only forward"): the first Ready of a Background form is stamped, and every
      // later state of this run keeps it (a hand-over, a restore spread the state), so the window keeps it in Ready to send until it is sent (renderer/ready-groups.js wasReady).
      const stamp = state.mode === 'fill' ? {readyToSendAt: state.readyToSendAt || now()} : {};
      return save(app, {...state, state: state.mode === 'fill' ? 'ready_for_review' : 'waiting_to_submit', signature: proof.signature, submitControl: proof.submitControl, held: proof.held, check: undefined,
        readyAt: changed || !state.readyAt ? now() : state.readyAt, factsOnly: proof.factsOnly === true && state.factsUnknown !== true, ...stamp});
    });
  }
  async function checkpoint(url, session, owner, proof) {
    return step(url, async (app, known) => {
      const state = await load(app, known);
      if (!own(state, session, owner)) return {ok: false};
      if (HELD.has(state.state)) return state;
      if (proof?.answer !== 'ready' || proof.step !== 'middle' || proof.requiredComplete !== true || proof.safe !== true || (state.mode === 'auto' && proof.pageCurrent !== true)) return manual(app, {...state, held: proof?.held}, 'incomplete_or_uncertain');
      return save(app, {...state, state: 'filling', factsUnknown: state.factsUnknown === true || proof.factsOnly !== true});
    });
  }
  async function reserve(url, session, owner, proof, config) {
    return pressing(url, async app => {
      const state = await load(app);
      const deny = reason => ({submit: false, reason, state: state?.state || ''});
      if (!own(state, session, owner) || state.mode !== 'auto' || state.manualOverride || HELD.has(state.state)) return deny('manual_or_already_attempted');
      if (limited(app, state)) return deny('kept_at_background');   // the last gate: `ready` already made it Background
      const stop = async reason => { const next = await manual(app, state, reason); return {submit: false, reason, state: next.state}; };
      // Why (7 Nov 2026, owner, #3363): the item's own mode and confirmation decide, not what Settings says now; an item queued without a confirmation (an older build) is handed over, never pressed.
      if (state.mode !== 'auto' || !state.chosenAt || !state.autoConfirmedAt) return stop('mode_changed_or_not_opted_in');
      // LinkedIn, queued or landed on (Gitar on #4054): its own turn (lib/easy-apply-limits.js sendTurn: the item's "LinkedIn may send" stamp, Easy Apply on, no pause, 15 a day, 2 min apart).
      // An address that cannot be read is refused first, whichever turn it would take (Gitar on #4240: a LinkedIn job whose page address was unreadable reached the turn).
      if (!readableAddress(url) || (proof?.page && !readableAddress(proof.page))) return stop('send_not_allowed_here');
      const onLinkedin = linkedinAddress(url) || linkedinAddress(proof?.page);
      if (!onLinkedin && !sendAllowedAt(url, proof?.page)) return stop('send_not_allowed_here');
      const linkedin = onLinkedin ? sendTurn(storage, state, new Date(now())) : {go: true};
      if (linkedin.stop) return stop(linkedin.stop);
      if (!proofOk(proof) || proof.signature !== state.signature) return stop('page_changed_or_incomplete');
      if (proof.botCheck !== false) return stop('bot_check_unknown');   // Why (2026-10-28, owner: add bot_check to the form judge): only an explicit "no robot check" from the judge lets the automatic press go; a check, or no word about it, is the person's
      // Why (20 Dec 2026, coordinator 27: "the wrong file sent to an employer"; the same day the kit's answer took the place of the person's): a form filled again may hold the kit's file or answer where the
      // person had chosen, typed or cleared theirs; it waits for them, also when their copy cannot be read (lib/kept-files.js, lib/kept-theirs.js).
      if (proof.filesLeft?.length || proof.notTheirs) return stop('incomplete_or_uncertain');   // words-ok: our own hand-off reason id
      const checks = config.auto || {};   // Why (2026-10-29, owner: "remove all checks"): no facts, fit or limit gate here; the wait, the page's proof and the kit's eligibility stay
      const kit = kitOf(await ask('applications', 'section', {app_id: app.id, name: KIT_SECTION}));
      if (!kitAllows({stage: app.stage, kit, allowIneligible: state.allowIneligible})) return stop('not_eligible');   // Why (2026-11-07, owner): stage proof always applies; only explicit false is overridden by this item's saved opt-in (lib/submit-proof.js).
      const waitMs = Math.max(0, Number(checks.waitMin ?? AUTO_DEFAULTS.waitMin)) * 60000;
      if (!state.readyAt || now() < state.readyAt + waitMs) return {...deny('waiting'), dueAt: state.readyAt + waitMs};
      if (linkedin.wait) return {...deny('waiting'), dueAt: linkedin.until};   // D2: the 2 min gap or tomorrow's first send; the form stays ready
      if (await hasReservation(app)) return stop('attempt_already_reserved');
      if (await openPress(app)) return stop(UNKNOWN);   // the person may have sent it themselves: "did it go?", never a second send
      // One Send per application (lib/send-owner.js): with Always on the site gives the permit, last before the press; without one nothing is pressed.
      const {refused, siteAttempt} = await autoPermit(app, state, {url, stopped, stop});
      if (refused) return refused;
      const attempt = uuid();
      // Why (2026-10-27, owner): reserve before the click; a crash or lost reply consumes the attempt and never creates a retry (the daily and per-employer limits are gone, 29 Oct 2026).
      await ask('events', 'add', {app_id: app.id, kind: RESERVED, at: new Date(now()).toISOString(), source: 'Full automation', source_id: `background:${session}:${attempt}`, changes: {session, attempt}});
      const next = await save(app, {...state, state: 'submitting', attempt, siteAttempt, submittedAt: now()});
      if (stopped()) { sendOwner.tell(url, siteAttempt, 'not_taken'); return stop('stopped'); }
      // Counted as the permit goes out, before the click (Gitar on #4240: not when a Stop cancels it first): a press whose answer is lost still counts (D2: a refused send counts too),
      // so the cap can only err low.
      if (onLinkedin) notePress(storage, new Date(now()));
      return {submit: true, attempt, state: next.state, control: proof.submitControl, signature: proof.signature};
    });
  }
  async function receipt(url, session, attempt, confirmed) {
    return step(url, async (app, known) => {
      const state = await load(app, known);
      if (!state || state.session !== session || !attempt || !(state.attempt === attempt && state.submittedAt || confirmed === true && state.refusedPress === attempt)) return {ok: false};   // refusedPress: the site's error stood, and it sent after all
      if (confirmed !== true) return manual(app, state, 'submission_outcome_unknown');
      return save(app, {...state, state: 'receipt_confirmed', receiptAt: now()});
    });
  }
  async function recoverBeforePress(app, state, {updated, kept, wasStopped, resumeOnUpdate}) {
    const stoppedOnQuit = wasStopped || stopped();
    const unsure = unsureRestart(state, {now: realNow(), mayRefill: !stoppedOnQuit && kept && canStart(app.stage)});
    if (unsure) return settleUnsure(unsure, {refill: next => requeue(app, next), ask: () => manual(app, state, UNKNOWN), keep: next => save(app, next)});
    if (!stoppedOnQuit && continuesAfterRestart(state, app.stage, {now: realNow()})) return goOn(app, state);
    if (!stoppedOnQuit && state.manualOverride && !olderRun(state)) return null;   // refused: it stays the person's with its own reason; what follows is for older runs
    if (!stoppedOnQuit && olderRun(state) && noPress(state) && canStart(app.stage)) {
      const continueFill = updated && resumeOnUpdate && updateCanContinue(state, app.stage);
      if (continueFill || kept && restorable(state)) return await hasReservation(app)
        ? manual(app, state, 'submission_outcome_unknown') : requeue(app, state, continueFill);
    }
    // Why (7 Nov 2026, owner, QA 12, and 19 Dec 2026, coordinator 27): a closed pre-submit form needs a handoff unless it can be safely reopened above. A person's Stop remains a Stop.
    if (!keptHandoff(state) && (state.manualOverride || !BEFORE_PRESS.has(state.state))) return null;
    return manual(app, state, stoppedOnQuit ? 'stopped' : updated ? 'app_updated' : 'app_closed');   // words-ok: our own hand-off reason ids, not page knowledge
  }
  /**
   * A press the app's quit cut off: the job is still `submitting` with no receipt, and the hidden browser that pressed it died with the app, so nothing will ever read the site's reply.
   * Hands it to the person as `submission_outcome_unknown` ("check whether it went through") whichever browser owned it; the attempt stays used, so it is never reserved again.
   * `afterMs` (default 0): only a press older than that is handed over, for a reply that never came with the app still open (the extension closed); a younger press may still be answered.
   * `quit`: an earlier run held the job. `updated` describes the version change. `resumeOnUpdate` means the updater's accepted quit interrupted this session.
   * Why (30 Oct 2026, #2598): Full automation pressed 80 s after a restart on the wait the quit cut off, through the reused hidden browser; so a continued run starts over, its old wait and judgment gone.
   * Why (19 Dec 2026, owner: "Yes, always continue (Recommended)"): a quit is no longer a Stop; only a run an older version queued still ends at one (lib/background-continue.js).
   * `pageGone`: the app still runs, but the page a sent run was stopped on is no longer there (lib/fill-again.js): asked "Was it sent?" (lib/unsure-restore.js sentAtCheck).
   * `kept`: a saved form can reopen in Background for review when it cannot use the updater-specific recovery path.
   * Returns the saved state, or null when this session's job is not mid-press or not old enough (another session's record is never touched).
   */
  async function interrupted(url, session, {afterMs = 0, quit = false, updated = false, kept = false, wasStopped = false, resumeOnUpdate = false, pageGone = false} = {}) {
    return serial(url, async app => {
      const state = await load(app);
      if (!state || state.session !== session) return null;
      if (quit) await reserveMissing(app, state);   // the person's Send whose reservation was still on its way at the quit
      if (pageGone && sentAtCheck(state)) return manual(app, state, UNKNOWN);
      if (quit) {
        const recovered = await recoverBeforePress(app, state, {updated, kept, wasStopped, resumeOnUpdate});
        if (recovered) return recovered;
      }
      if (state.state !== 'submitting' || state.receiptAt) return null;
      if (afterMs && now() - (state.submittedAt || 0) < afterMs) return null;
      return manual(app, state, 'submission_outcome_unknown');
    });
  }
  /**
   * The person's own "It was not sent" on a press without a confirmation: the job may be filled again (queue 'fill', Apply in Chrome) and only they press Submit. -> the saved state, or null when the job holds no such press.
   * The attempt stays used: a press made on our servers has no reservation here, so one is written and `reserve` refuses this job too. `notSentAt` goes with every later run of the job.
   * Invariant: called only from a press in the app's window (lib/session-handlers.js, lib/apply-handlers.js), never for the extension, a page, the AI or a server. Guard: test/guards/safety/pressed-unsure.test.js.
   */
  // A restored form starts over at the queue, its owner and its last judgment cleared: only a fresh judgment of the reopened page makes it ready again.
  // A run that continues by itself keeps its mode and its original stamps (`goOn` below, and the update recovery of older runs). An older version's kept form waits at Ready for the person.
  // `keepMode`: the run keeps its mode and stamps. `resumed`: its page was cut off mid-run and goes on (the extension refuses that for a form already handed to the person); otherwise it is reopened afresh from its kept form.
  const requeue = (app, state, keepMode = false, resumed = keepMode) => save(app, {...state,
    ...(state.mode === 'auto' && !keepMode ? {mode: 'fill', restoredFrom: 'auto', autoConfirmedAt: '', linkedinConfirmedAt: ''} : {}),
    state: 'queued', owner: '', launchedAt: 0, signature: '', submitControl: '', readyAt: 0, ...keepsNeeds(state),
    restoredAt: resumed ? 0 : realNow(), resumedAt: resumed ? realNow() : state.resumedAt, reopenedBy: '',
    manualOverride: false, reason: '', handoffAt: 0});
  // A run that continues by itself (lib/background-continue.js) keeps its mode and its own confirmation, unless its job may run in Background only; a reserved press is asked about instead.
  const goOn = async (app, state) => (await hasReservation(app) && !state.refusedPress ? manual(app, state, UNKNOWN) : requeue(app, {...state, reopens: reopenedNow(state, realNow())}, state.mode === 'fill' || !(limited(app, state) || backgroundOnly(state)), !(state.manualOverride || state.state === 'queued' && state.restoredAt)));   // a held form reopens afresh, also after a second restart while it still waits in the queue: found mid-question it was refused (journey, 21 Dec 2026)
  /** The hidden browser restarted under a filled form (lib/browser-unanswered.js): it is queued again, refilled from its kept form when there is one (`kept`; an older version's run needs it). -> the saved state, or null (not restorable, stopped, applied meanwhile, another session's). */
  async function restore(url, session, {kept = true} = {}) {
    return serial(url, async app => {
      const state = await load(app);
      if (state?.session !== session || stopped()) return null;
      if (continuesAfterRestart(state, app.stage, {now: realNow()})) return goOn(app, state);
      return kept && olderRun(state) && restorable(state) && noPress(state) && canStart(app.stage) && !await hasReservation(app) ? requeue(app, state) : null;
    });
  }
  // Every check of carryOn, on the state read now. -> {state, run: 'fill' | 'auto'}, or null when the run may not go on.
  async function carryable(app, session, {mode, pageGone}) {
    const reserved = hasReservation(app);   // both reads at once: each is a store run of its own (A60)
    reserved.catch(() => {});   // its failure is thrown where it is awaited
    const state = await load(app);
    if (state?.session !== session || !mayCarryOn(state, {pageGone}) || await reserved) return null;
    const run = mode === 'auto' && refillMode(state).mode === 'auto' && !limited(app, state) ? 'auto' : 'fill';   // decided on the state just loaded, whatever the press went by (refill-mode.js)
    return (run === 'auto' ? STARTABLE_STAGES.includes(app.stage) : canStart(app.stage)) ? {state, run} : null;
  }
  /** Whether carryOn would take this run now, its page still open; nothing is written. Asked before that page is closed (lib/continue-application.js): one pressed meanwhile is the page the person checks (Codex on #5057). Rejects when the store does not answer. */
  const carries = (url, session, {mode}) => serial(url, async app => !!await carryable(app, session, {mode, pageGone: false}));
  /**
   * The person goes on with a kept form whose page is gone (lib/continue-application.js): the SAME run is queued again, in `mode` (lib/fill-again.js refillMode) or lower when the job is kept at Background,
   * with its own stamps. Its last judgment is cleared, so the form is judged again and Full automation waits its whole time again. From this press on it continues after a restart by itself, also when an older version queued it. -> the saved state, or null (another session, cancelled, pressed, applied).
   * Why beside `restore` (20 Dec 2026, agreed with fa): that one is the browser's restart, where Full automation comes back as Background; a press keeps the job's mode (owner, 19 Dec 2026).
   */
  async function carryOn(url, session, {mode, pageGone = false}) {
    lane.front(url);
    return serial(url, async app => {
      const found = await carryable(app, session, {mode, pageGone});
      if (!found) return null;
      const {state, run} = found;
      return save(app, {...state, continues: CONTINUES, mode: run, ...(run === 'fill' ? {autoConfirmedAt: '', linkedinConfirmedAt: ''} : {}), state: 'queued', owner: '', launchedAt: 0, signature: '', submitControl: '', readyAt: 0,
        ...(state.readyToSendAt && !wasReady(state) ? {readyToSendAt: 0} : {}),   // one with a question open is Ready again only once its own check says so (owner, 21 Dec 2026)
        restoredAt: realNow(), resumedAt: 0, reopenedBy: 'person', reopeningNeeds: false, manualOverride: false, reason: '', handoffAt: 0});
    });
  }
  /**
   * "Fill it again" (lib/fill-again.js) on a form handed to the person before any press (`keptHandoff`, `refillable`; `pageGone`: the controller found no tab of it): its run ends as 'stopped', so `queue` starts a new one.
   * Why (coordinator 27, 18 Dec 2026, live): the button said nothing and started nothing, because the held hand-off still answered `queue` as live. -> the saved state, or null (another session's, a bot check, a press).
   */
  async function endHandoff(url, session, {pageGone = false} = {}) {
    return serial(url, async app => {
      const state = await load(app);
      if (state?.session !== session || !(keptHandoff(state) || refillable(state, pageGone)) || await hasReservation(app)) return null;   // a reserved press stays the person's, as in endedRun
      return save(app, {...state, state: 'needs_user_handoff', reason: 'stopped', stopSource: 'refill', handoffAt: now()});   // an ended hand-off (finishedHandoff), so `queue` starts a new run
    });
  }
  /**
   * Continue filling on a held Background form (owner, 18 Dec 2026, via coordinator 27: "fill only the newly answered fields into that same page and then go on"): the person answered its
   * question in the app, so the run goes back to filling on the same page and the extension judges it again (lib/background-apply-controller.js answerHeld). Only a question
   * hand-over (incomplete_or_uncertain) of a 'fill' or Full automation run, never a bot check or a press (attempt). -> the saved state, or null.
   * Why (owner, 19 Dec 2026, asked in session fa: "Yes, carry on (Recommended)"): a Full automation item goes on after the answer with its own stamp (mode, chosenAt, autoConfirmedAt kept);
   * its Submit is still only reserve's, after a fresh judgment of the page.
   */
  async function resume(url, session, owner) {
    return serial(url, async app => {
      const state = await load(app);
      const asked = state?.session === session && state.owner === owner && (state.mode === 'fill' || state.mode === 'auto') && state.state === 'needs_user_handoff' && state.reason === 'incomplete_or_uncertain' && !state.attempt;   // words-ok: our own hand-off reason id, not page knowledge
      return asked ? save(app, {...state, state: 'filling', manualOverride: false, reason: '', handoffAt: 0, resumedAt: now()}) : null;
    });
  }
  /** The person did the check or signed in on the held page (lib/check-resume.js): the run goes on; `still`: a new page asks for the check again, counted. -> the saved state, or null. */
  const afterCheck = (url, session, owner, {solved = false, still = false, retry = false} = {}) => serial(url, async app => {
    const state = await load(app), next = own(state, session, owner) ? (retry ? retried(state) : still ? stillAsked(state) : wentOn(state, {solved, now: now()})) : null;
    return next && save(app, next);
  });
  async function notSent(url) {
    sendOwner.chromeEnded(url, 'no');   // a Send in their own Chrome is answered by the same "It was not sent"
    return serial(url, async app => {
      const state = await load(app);
      // Their answer while it is filled again (unsurePress) ends that run too: the window removes the session and closes its page, so a run left active would hold the job for good.
      if (!state?.unsurePress && (state?.state !== 'needs_user_handoff' || state.reason !== 'submission_outcome_unknown')) return null;
      if (!(await ask('events', 'list', {kind: RESERVED})).some(event => event.app_id === app.id)) {
        await ask('events', 'add', {app_id: app.id, kind: RESERVED, at: new Date(realNow()).toISOString(), source: 'Full automation', source_id: `background:${state.session}:not-sent`, changes: {session: state.session}});
      }
      const ended = state.unsurePress && !HANDED_STATES.has(state.state) ? {state: 'needs_user_handoff', manualOverride: true, handoffAt: now()} : {};
      const at = realNow(); sendOwner.saidNo(url, at);
      return save(app, {...state, ...ended, unsurePress: false, notSentAt: at, reason: 'not_sent'});
    });
  }
  async function humanReceipt(url, session, owner, pressedAt) {
    lane.front(url);
    return step(url, async (app, known) => {
      const state = await load(app, known);
      if (!own(state, session, owner) || !Number.isFinite(pressedAt) || pressedAt < state.queuedAt || realNow() - pressedAt > 15 * 60000) return {ok: false};
      return save(app, {...state, state: 'receipt_confirmed', humanSubmittedAt: pressedAt, receiptAt: realNow()});
    });
  }
  /**
   * cs 4/4 (model A): hands an item that has not pressed to the cloud. -> the saved `cloud` state, or null when it cannot press any more (handed over, pressed, receipt), is not Full automation, or is another session's.
   * The item keeps its own stamp (mode, chosenAt, autoConfirmedAt); the Mac then never claims, readies or reserves it again, and the next start's quit sweep leaves it (state is not BEFORE_PRESS).
   */
  async function sendToCloud(url, session, {fillOnly = false} = {}) {   // `fillOnly`: only a one-job run marks a Fill item (background-apply-cloud.js adopt). It presses nothing, so neither "It was not sent" nor the job's own limit keeps it here (24 Dec 2026)
    return serial(url, async app => {
      const state = await load(app);
      if (!state || state.session !== session || state.mode !== (fillOnly ? 'fill' : 'auto') || (!fillOnly && (state.notSentAt || limited(app, state))) || state.manualOverride || !BEFORE_PRESS.has(state.state) || await openPress(app)) return null;   // a limited job is never sent from our servers either
      await sendOwner.give(url);   // given back first: our server drops a job this computer still holds
      return save(app, {...state, state: 'cloud', was: state.state, cloudAt: realNow()});
    });
  }
  /** cs 4/4: a send that failed puts the item back where it was (the Mac stays on at a lock or sleep and goes on, a quit hands it over at the next start as before). -> the restored state, or null (not a cloud item). */
  async function unsend(url, session) {
    return serial(url, async app => {
      const state = await load(app);
      if (!state || state.session !== session || state.state !== 'cloud' || !BEFORE_PRESS.has(state.was)) return null;
      const {was, cloudAt: _sentAt, ...rest} = state;
      return save(app, {...rest, state: was});
    });
  }
  /**
   * cs 4/4: the site's outcome for a `cloud` item ({state: submitted | not_submitted | unknown | failed, attempt, reason}). submitted is a receipt; unknown is "check whether it went through"; anything else
   * keeps the site's reason for the person. -> the saved state, or null (another session, a receipt already, not a cloud item). A press (submitted, unknown) after the person's Stop is still recorded
   * (the Stop and the press crossed): never hidden; a refusal after a Stop changes nothing.
   */
  async function fromCloud(url, session, outcome) {
    return serial(url, async app => {
      const state = await load(app); if (!state || state.session !== session || state.receiptAt) return null;
      const pressed = ['submitted', 'unknown'].includes(outcome?.state), held = /^held_/.test(outcome?.state) ? {next: heldPress(state, outcome.state, realNow())} : null;
      if (held) return held.next && save(app, held.next);
      if (state.state !== 'cloud' && !(pressed && state.state === 'needs_user_handoff' && !state.attempt && state.cloudAt > 0)) return null;
      if (outcome.state === 'submitted') return save(app, {...state, state: 'receipt_confirmed', manualOverride: false, via: 'cloud', cloudAttempt: String(outcome.attempt || '').slice(0, 80), receiptAt: realNow()});
      return manual(app, state, outcome.state === 'unknown' ? 'submission_outcome_unknown' : String(outcome?.reason || 'needs_user').slice(0, 80));
    });
  }
  /** Whether a store error says the job has no Application record: nothing can ever be written for it, so a caller treats the item as gone, not as a failure to retry. A method, not an import, so lib/background-apply-cloud.js does not import this module (arch no-circular). */
  const noApplication = error => error?.code === NO_APPLICATION;
  const lift = createLift({serial, load, save, ask, lowered, endedRun, log});
  return {lift, calls: lane.calls, queue, ended, claim, handoff, ready, checkpoint, reserve, reserveSent, pressedInChrome, pressRefused, receipt, interrupted, restore, carries, carryOn, mayCarryOn, endHandoff, personPress, resume, afterCheck, humanReceipt, notSent, sendToCloud, unsend, fromCloud, read, noApplication, front: lane.front, isFront: lane.isFront};
}
