// Pure: whether a held form's answers go into the page the hidden browser still holds (Continue filling, lib/held-answer.js), shared by the drawer and main.
// Why (owner, 18 Dec 2026, via coordinator 27: Continue filling on a held page "must fill only the newly answered fields into that same page and then go on"; the 0.9.71 retest, A01).

const GOES_ON = 'incomplete_or_uncertain';   // words-ok: our own hand-off reason id, not page knowledge

/** `item`: an Applying session. -> true for a Background run handed over on a question, not ended: never a bot check, a press with no confirmation, or Full automation. */
export const answersInPage = item => {
  const held = item?.background;
  return !!held && held.mode === 'fill' && held.state === 'needs_user_handoff' && held.reason === GOES_ON && !item.outcome;
};
