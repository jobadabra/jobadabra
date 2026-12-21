// What the live view of one hidden form did, as fixed codes and counts, for one line of the app's log (A108: a view that froze after a confirmed Send left no trace of why).
// Never page text, an answer or an address: only the view's states, the event that moved it, the band's status kind and how many pictures were painted or dropped.
// Guard: test/unit/renderer/live-trace.test.js.

const KINDS = new Set(['hidden', 'opening', 'showing', 'closed']);
const EVENTS = new Set(['watch', 'hide', 'answer', 'picture', 'dropped', 'page', 'filling', 'status']);
const STATUSES = new Set(['queued', 'working', 'reopening', 'ready', 'yours', 'sending', 'sent', 'refused', 'unknown']);   // drawer-status.js kinds; any other is 'other'
const word = (value, known) => (known.has(value) ? value : 'other');
const count = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);

/** -> the line's facts {from, to, why, status, painted, dropped}, or null when nothing worth a line changed (the same state with no new status). */
export function traceOf({from, to, why, status = '', painted = 0, dropped = 0}) {
  if (from === to && why !== 'status') return null;
  return {from: word(from, KINDS), to: word(to, KINDS), why: word(why, EVENTS), status: status ? word(status, STATUSES) : '', painted: count(painted), dropped: count(dropped)};
}
