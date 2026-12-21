// What the page was after a Send with no confirmation (A63/A65, A88): the words, how long a run keeps them, and which later read replaces one.

export const UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason id, not page knowledge
const WORDS = new Set(['form', 'unsent', 'moved', 'refused', 'spam', 'check_failed']);   // unsent: the form is still there and nothing left the page (extension/press-traffic.js)

/** A word the app lets through; anything else is unknown ''. */
export const afterWord = word => (WORDS.has(word) ? word : '');

/**
 * The after-Send fields a saved run keeps: the word while the outcome is unknown (handed over, or being filled again after it, lib/unsure-restore.js), and when the page was read.
 * A refused application filled again after a restart still says it was refused, never "Was this sent?".
 */
export function keptAfter(state, {afterPress, afterAt}) {
  const handed = state.reason === UNKNOWN && state.state === 'needs_user_handoff';
  return {...((handed || state.unsurePress) && WORDS.has(afterPress) ? {afterPress} : {}), ...((state.reason === UNKNOWN || state.unsurePress) && afterAt ? {afterAt} : {})};
}

/** The word a hand-over is saved with: only an unknown outcome carries one. A read of the page (it has a time) says what it says, also nothing; a run filled again after an unknown press keeps its word until then. */
export const handedWord = (state, reason, word, at) => (reason === UNKNOWN && (word || at) ? word : state.unsurePress ? state.afterPress : '');

// Once a read is timed, only a newer one counts, also over an empty word (Codex on #5087). Untimed, a word that arrives after a quit already handed the run over is filled in once.
const newerRead = (state, word, at) => (state.afterAt ? at > state.afterAt : !!word && !state.afterPress);
/** Whether this report of an already handed-over unknown outcome replaces what the run says the page was. */
export const replacesWord = (state, reason, word, at) => reason === UNKNOWN && state.reason === UNKNOWN && !!state.manualOverride && newerRead(state, word, at);
