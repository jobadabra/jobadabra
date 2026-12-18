// What an Apply batch says about the jobs it left to their own open sessions (lib/apply.js start): a form waiting for the person, or one still applying.
// Owner, 18 Dec 2026 (via coordinator 27): a batch of 7 got 4 and nothing said why; a form waiting for the person is "waiting for you in Applying", one still filling "already applying".

// The jobs a batch left to their own sessions, as counts for the dialog (renderer/apply-result-model.js) and one sentence for the Chrome answer.
export function applyingNote(chosen, applying, waiting = 0) {
  if (!applying && !waiting) return {};
  const parts = [waiting && `${waiting} waiting for you in Applying`, applying && `${applying} already applying`].filter(Boolean);
  return {...(applying ? {alreadyApplying: applying} : {}), ...(waiting ? {waitingForYou: waiting} : {}), message: `${chosen.length} new; ${parts.join('; ')}, left to their sessions.`};
}

/** No new job at all, `applying` still applying and `waiting` waiting for the person: the batch's refusal, with the same counts. */
export function allLeft(applying, waiting) {
  const {message: _said, ...counts} = applyingNote([], applying, waiting);
  return {ok: false, ...counts, error: waiting ? `All your open jobs are already applying or waiting for you in Applying (${applying + waiting}). Press Find jobs for new ones.` : `All your open jobs are already applying (${applying}). Press Find jobs for new ones.`};
}
