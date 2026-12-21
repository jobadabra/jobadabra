// Which held sessions a person may un-hold themselves, on the page: a leaf both background-session.mjs and check-passed.js read.

const WALL = /^captcha_/;   // words-ok: our own hand-off reason ids, not page knowledge
/** Whether a hand-over for `reason` only says again what the app was already told: the row is held at that very check, or `reason` is the weaker, before-the-form one. */
// Why (review on #5136): a check on the form itself after one before it is news, the only hand-over that shows the person the window, so it is never dropped.
export const saidAlready = (row, reason) => !!row?.told && row.manualRequired === true && WALL.test(row.manualReason || '') && (reason === row.manualReason || reason === 'captcha_preflight');   // words-ok: our own hand-off reason id, not page knowledge
/** Whether `reason` is a check's: only such a hand-over can be overtaken by the person passing it. */
export const isCheckReason = reason => WALL.test(reason || '');
/** Whether this session's row is held at a check the person may do on its page. */
export const atWall = row => !!row && row.mode !== 'read' && row.manualRequired === true && !row.attempt && !row.pageHeld && WALL.test(row.manualReason || '');
