// Whether a sent application waits for a code its site e-mailed: the one answer the list's row, the drawer, the bell and the away message read (owner, 23 Dec 2026: they said "Robot check" where the drawer asked for the code).
// The fact itself (`codeAsked` on the session's background) is main's: lib/code-step.js, the AI's reading of the page after the Send with the code's boxes on it. Pure. Guard: test/unit/main/code-step.test.js.

/** Whether this run may have a code step: sent, and handed over for something its site asks. */
export const mayAskCode = background => !!background?.submittedAt && ['needs_user_handoff', 'manual_submit_required'].includes(background.state) && background.reason === 'captcha_runtime';   // words-ok: our own hand-off reason id
/** Whether its site asks for the e-mailed code now. */
export const codeWaits = background => mayAskCode(background) && background.codeAsked === true;
