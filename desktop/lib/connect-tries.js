// The last try to connect each connection that did not end connected: what its "Report" button sends (renderer/pages/connect-report.js).
// Why (21 Dec 2026, owner: "after the user tried to install/connect any connection (Linkedin/Gmail...) let's add the 'Report' button, also customized for that specific situation").
// Kept in memory only, and apart from the technical reports: the person's own report needs it even with those off. Fixed codes and counts only:
// never an address, a password, a code, a cookie, a token or a page's text. Guard: test/unit/main/connect-tries.test.js.
const tries = new Map();     // connection -> the try to report
const newest = new Map();    // connection -> the number of the press that may still write it
const routes = new Map();    // connection -> which way the last press went (a fixed word): beside the try, so the person's Report stays as it was
let presses = 0;
const CODE = /^[a-z][a-z0-9_-]{0,39}$/, ATTEMPT = /^[A-Za-z0-9_-]{1,40}$/;
const word = value => (typeof value === 'string' && CODE.test(value) ? value : '');
const id = value => (typeof value === 'string' && ATTEMPT.test(value) ? value : '');

/** A press at `connection` began: until it ends it is a stall with no answer (the button shows it after a minute). A press on top of a waiting one keeps the first start. -> its number, for end and step. */
export function beginTry(connection, {attempt = '', route = ''} = {}, now = Date.now()) {
  const mine = ++presses, waiting = tries.get(connection);
  newest.set(connection, mine);
  routes.set(connection, word(route));
  tries.set(connection, {step: waiting?.stalled ? waiting.step : '', reason: 'no-answer', attempt: id(attempt), stalled: true, at: waiting?.stalled ? waiting.at : now});
  return mine;
}

/** The waiting press reached `step`. */
export function stepTry(connection, mine, step) {
  if (newest.get(connection) === mine) tries.get(connection).step = word(step);
}

// A hand-over that is only the next step (a repository to pick, an install page opened): nothing failed. A refused key is also the person's to correct, and it did not connect.
const NEXT_STEP = new Set(['choose', 'opened-page']);

/** How press `mine` ended: 'ok' clears the connection whatever came after it; a next step for the person leaves nothing; else the failure is kept, unless a later press or a success came meanwhile. */
export function endTry(connection, mine, outcome, reason = '', now = Date.now()) {
  if (outcome === 'ok') return connected(connection);
  if (newest.get(connection) !== mine) return;
  const waiting = tries.get(connection);
  if (outcome === 'handoff' && NEXT_STEP.has(reason)) return void tries.delete(connection);
  tries.set(connection, {step: waiting.step, reason: outcome === 'cancelled' ? 'cancelled' : word(reason) || 'failed', attempt: waiting.attempt, stalled: false,
    seconds: Math.max(0, Math.round((now - waiting.at) / 1000)), at: now});
}

/** It connected: nothing left to report, and an older press still waiting writes nothing. */
export const connected = connection => { tries.delete(connection); newest.delete(connection); };

/** Which way the last press at `connection` went ('built-in', 'cli'…), or ''. */
export const routeOf = connection => routes.get(connection) || '';

/** -> {connection: {step, reason, seconds, attempt, stalled, at}} of the tries that did not connect (or have not yet). */
export const connectTries = (now = Date.now()) => Object.fromEntries([...tries].map(([connection, kept]) => [connection, kept.stalled ? {...kept, seconds: Math.max(0, Math.round((now - kept.at) / 1000))} : {...kept}]));

/** A connect handler's answer -> what trackFlow reads: a fixed code only, never its message. A needed choice or repository is the person's turn. */
export const connectRead = answer => (answer?.ok ? {ok: true} : {ok: false, code: answer?.needsRepo || answer?.needsChoice ? 'choose' : word(answer?.code || answer?.reason) || 'failed', handoff: !!(answer?.needsRepo || answer?.needsChoice)});
