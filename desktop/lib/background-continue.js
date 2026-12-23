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
// The hand-overs that only say the page needs something, or was lost. Not here: a Stop or Cancel, a settled end, a form taken to the person's own browser (they may have sent it there), and a captcha or bot check: that one opens again only when the person presses (lib/fill-again.js), so no site that asked for a person is visited with nobody there.
const UNFINISHED = new Set(['incomplete_or_uncertain', 'needs_user', 'browser_session_unavailable', 'not_started', 'judgment_unavailable', 'page_unavailable', 'page_moved', 'page_changed_or_incomplete', 'kit_unread']);   // words-ok: our own hand-off reason ids, not page knowledge

// A handed-over page that is lost again and again (a browser that keeps dying, a site that keeps closing it) is the person's after this many tries.
const TRIES = 2, TRIES_MS = 10 * 60 * 1000;
/** Pure: the times of this run's last reopenings, with one more at `now`. */
export const reopenedNow = (state, now) => [...(state.reopens || []).filter(at => now - at < TRIES_MS), now];
const triedEnough = (state, now) => !!state.manualOverride && reopenedNow(state, now).length > TRIES;

/** Pure: whether no Submit of this run, ours or the person's, was pressed or may have been. The reservation events are the store's to check. */
export const noPress = state => !state.attempt && !state.submittedAt && !state.humanSubmittedAt && !state.receiptAt && !state.notSentAt;

const unfinished = state => (state.manualOverride ? state.state === 'needs_user_handoff' && UNFINISHED.has(state.reason) : LIVE.has(state.state));   // words-ok: our own state id
/** Pure: whether a card's kept `background` state is worth asking the store about; the store decides with continuesAfterRestart. */
export const mayContinue = background => !!background && unfinished(background);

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
