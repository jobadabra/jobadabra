// Which unfinished background applications continue by themselves after a restart, in which mode, and which never do. The store (background-apply-store.js) asks it inside the job's own chain.
// Why (19 Dec 2026, owner, asked via AskUserQuestion: "Yes, always continue (Recommended)"): "An unfinished Background or Full automation job continues by itself after any restart, an update, a crash or the person's own quit,
// in its own mode with its own confirmation, through the same Submit gate. Only Stop or Cancel ends it. A job whose Submit may already have been pressed is never refilled or sent again: it asks 'did it go?'."
// Guard: test/guards/safety/always-continue.test.js (every hold reason × every kind of restart × both modes).
import {canStart, STARTABLE_STAGES} from './apply-eligibility.js';
import {PRE_READY} from './update-apply-recovery.js';

/** The stamp a run queued by this version carries. A run an older version queued has none and keeps the rule it was started under: the person quit then knowing that a quit stops it. */
export const CONTINUES = 1;
/** Pure: whether an older version queued this run: only such a one is recovered by the older rules (background-apply-store.js), which open its kept form for the person's Submit. */
export const olderRun = state => state?.continues !== CONTINUES;
const LIVE = new Set([...PRE_READY, 'ready_for_review', 'waiting_to_submit']);
// The hand-overs that only say the page needs something, or was lost. Not here: a Stop or Cancel, a settled end, a form taken to the person's own browser (they may have sent it there), and a captcha or bot check: that one is filled again once (refillsOnceAfterCheck below), then opens only when the person presses (lib/fill-again.js).
const UNFINISHED = new Set(['incomplete_or_uncertain', 'needs_user', 'browser_session_unavailable', 'not_started', 'judgment_unavailable', 'page_unavailable', 'page_moved', 'page_changed_or_incomplete', 'kit_unread']);   // words-ok: our own hand-off reason ids, not page knowledge

// A handed-over page that is lost again and again (a browser that keeps dying, a site that keeps closing it) is the person's after this many tries.
const TRIES = 2, TRIES_MS = 10 * 60 * 1000;
/** Pure: the times of this run's last reopenings, with one more at `now`. */
export const reopenedNow = (state, now) => [...(state.reopens || []).filter(at => now - at < TRIES_MS), now];
const triedEnough = (state, now) => !!state.manualOverride && reopenedNow(state, now).length > TRIES;

/** Pure: whether no Submit of this run, ours or the person's, was pressed or may have been. The reservation events are the store's to check. */
export const noPress = state => !state.attempt && !state.submittedAt && !state.humanSubmittedAt && !state.receiptAt && !state.notSentAt && !state.personPressAt;

const unfinished = state => (state.manualOverride ? state.state === 'needs_user_handoff' && UNFINISHED.has(state.reason) : LIVE.has(state.state));   // words-ok: our own state id
/** Pure: whether a card's kept `background` state is worth asking the store about; the store decides with continuesAfterRestart. */
export const mayContinue = background => !!background && unfinished(background);

// Why (A292, 24 Dec 2026, the owner's restart to 0.9.109): for the first minute a form that was coming back by itself still said "Read the answers, then send" in its row and "This form was closed … Continue" in its
// drawer. From the start until its own look has answered, the window is told it is coming back. In memory only, for the window only: every decision reads the saved run. Guard: test/journeys-restart-first-form.js.
const coming = new Set();   // session ids
/** Whether the start brings `item` back by itself, as far as its list entry says; the store decides. Never one with a press on it. */
export const comesBack = item => !!item && !item.outcome && item.stuck !== 'stopped' && mayContinue(item.background);
/** At the app's start, before the window reads the list: `items` are the sessions the last run left. */
export const startComing = items => { coming.clear(); for (const item of items) if (comesBack(item) && noPress(item.background) && Date.parse(item.startedAt)) coming.add(item.id); };   // with no start time the look at the last run's forms skips it
/** `id` was looked at: from now on its own state says it. -> whether it was still said to be coming back. */
export const lookedAt = id => coming.delete(id);
/** `item` as the window draws it: one that is coming back is a reopened form waiting to open. Any other as it is. */
export const asComing = item => (item && coming.has(item.id) && comesBack(item)   // asked again: a Stop meanwhile is shown at once
  ? {...item, background: {...item.background, ...keepsNeeds(item.background), state: 'queued', reason: '', manualOverride: false, waitsForSlot: false, restored: true, pressed: false}} : item);

/** Pure: whether the saved `state` of a job at `stage` continues by itself at `now`, after its page was lost (a restart of the app or of the hidden browser). */
export function continuesAfterRestart(state, stage, {now = 0} = {}) {
  if (olderRun(state) || !state.chosenAt || state.cloudAt || !noPress(state)) return false;
  if (!unfinished(state) || triedEnough(state, now)) return false;
  return state.mode === 'auto' ? !!state.autoConfirmedAt && STARTABLE_STAGES.includes(stage) : state.mode === 'fill' && canStart(stage);
}

/** Pure: whether this job may run in Background only: its own limit says so, or says something this version cannot read. No limit at all is none. */
export const backgroundOnly = state => state.maxAutomation !== undefined && state.maxAutomation !== 'full';

// Why (A265, owner, 23 Dec 2026, 0.9.104 → 0.9.105): a job that waited for the person jumped to "Filling" while a restart reopened its page. It stays theirs until the new page is judged.
const REOPENS_AS = new Set(['queued', 'preflight', 'filling']);   // words-ok: our own state ids
/** `requeued` with `reopeningNeeds` when `state`, as the restart found it, waited for the person. */
export const keepsNeeds = state => ((state.manualOverride ? state.state === 'needs_user_handoff' : state.state === 'ready_for_review' && !state.readyToSendAt) ? {reopeningNeeds: true} : {});   // words-ok: our own state ids
/** Pure: the mark goes with the first state that is no longer the reopening itself. */
export const reopeningEnded = state => (state.reopeningNeeds && !REOPENS_AS.has(state.state) ? {...state, reopeningNeeds: false} : state);

// Why (A136 as the owner changed it, 24 Dec 2026, asked with choices: "Yes, once by itself"): a filled form that stopped at a site's check is filled again once by itself after a restart, from its kept answers,
// because many such checks were never there for a person (an invisible check's badge, a check that clears itself). Only once: a check that stands again is the person's, and nothing opens that site again until they press.
// Never one that was or may have been sent (noPress), one of our servers, an older version's run, or one with no kept form; it comes back in Background, so nothing is sent without the person's own Submit.
const AT_CHECK = new Set(['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']);   // words-ok: our own hand-off reason ids, not page knowledge
/** Pure: whether the saved `state` of a job at `stage`, held at a site's check, is filled again once by itself after a restart. `kept`: its form was kept on this computer. */
export const refillsOnceAfterCheck = (state, stage, {kept = false} = {}) => kept && !olderRun(state) && !!state.chosenAt && !state.cloudAt && noPress(state) &&
  state.manualOverride === true && AT_CHECK.has(state.reason) && !state.checkRefillAt && ['fill', 'auto'].includes(state.mode) && canStart(stage);
