// The last try to connect each connection that did not end connected: what its "Report" button sends (renderer/pages/connect-report.js).
// Why (21 Dec 2026, owner: "after the user tried to install/connect any connection (Linkedin/Gmail...) let's add the 'Report' button, also customized for that specific situation").
// Kept in memory only, and apart from the technical reports: the person's own report needs it even with those off. Fixed codes and counts only:
// never an address, a password, a code, a cookie, a token or a page's text. Guard: test/unit/main/connect-tries.test.js.
const tries = new Map();
const CODE = /^[a-z][a-z0-9_-]{0,39}$/;
const word = value => (typeof value === 'string' && CODE.test(value) ? value : '');

/** Keeps how a try at `connection` ended: its step, reason code, seconds and the attempt id of its automatic report ('' when reports are off). */
export function noteTry(connection, {step = '', reason = '', seconds = 0, attempt = '', stalled = false} = {}, now = Date.now()) {
  if (!word(connection)) return;
  tries.set(connection, {step: word(step), reason: word(reason) || 'failed', seconds: Math.max(0, Math.round(seconds) || 0), attempt: word(attempt), stalled: !!stalled, at: now});
}

/** It connected: nothing left to report. */
export const connected = connection => { tries.delete(connection); };

/** -> {connection: {step, reason, seconds, attempt, stalled, at}} of the tries that did not connect. */
export const connectTries = () => Object.fromEntries(tries);

/** A connect handler's answer -> what trackFlow reads: a fixed code only, never its message. A needed choice or repository is the person's turn. */
export const connectRead = answer => (answer?.ok ? {ok: true} : {ok: false, code: word(answer?.code || answer?.reason) || 'failed', handoff: !!(answer?.needsRepo || answer?.needsChoice)});
