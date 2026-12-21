// Which held sessions a person may un-hold themselves, on the page: a leaf both background-session.mjs and check-passed.js read.

const WALL = /^captcha_/;   // words-ok: our own hand-off reason ids, not page knowledge
/** Whether this session's row is held at a check the person may do on its page. */
export const atWall = row => !!row && row.mode !== 'read' && row.manualRequired === true && !row.attempt && !row.pageHeld && WALL.test(row.manualReason || '');
