// What "Use" on a proposed answer shows while the employer's form checks the value: settled by the form's own report, or by a time limit, never stuck on "Checking…".
// Why (owner's 0.9.71 retest, 18 Dec 2026, A02): on 9fin the fill's answer took 18.2 s; the form already had the value and 0 left, yet the editor stayed disabled on "Checking…"
// until the drawer was closed and opened again. Drawn by pages/need-proposal.js; guard test/unit/renderer/use-attempt.test.js.

/** How long a value may stay "Checking…" before the row says so and lets the person try again. */
export const CHECK_LIMIT_MS = 20000;

// A real report of the form carries its list of empty fields; one without (a partial or refreshed state) proves nothing (Claude review on #4926).
const isReport = report => Array.isArray(report?.pending) || Array.isArray(report?.missing);
const emptyIn = report => [...(report?.pending || report?.missing || []), ...(report?.optional || [])];

/**
 * Pure: the attempt to draw for one field. `tried`: {state: 'waiting'|'filled'|'failed', value, at?, report} (report: the form's report when Use was pressed); `reported`: the latest
 * report. A report newer than the press that no longer lists the field settles a waiting row as filled; a waiting row past CHECK_LIMIT_MS fails with `timedOut` (its value kept for
 * Use again); a filled row that a newer report lists as empty again fails. -> the attempt (the same object when nothing changes).
 */
export function settleAttempt(tried, reported, label, now = Date.now()) {
  if (!tried) return tried;
  // Fresh: a real report received after the press (`seenAt`, stamped as it reaches the window: session-needs.js), never one that was on its way before it (Claude review on #4926).
  const fresh = isReport(reported) && reported !== tried.report && (reported.seenAt ?? 0) >= (tried.at ?? 0);
  if (tried.state === 'waiting') {
    if (fresh && !emptyIn(reported).includes(label)) return {...tried, state: 'filled', kept: false, report: reported};
    if (now - (tried.at || now) >= CHECK_LIMIT_MS) return {...tried, state: 'failed', timedOut: true};
    return tried;
  }
  if (tried.state === 'filled' && fresh && emptyIn(reported).includes(label)) return {...tried, state: 'failed'};
  return tried;
}

/**
 * Arms one redraw for a field's time limit (per `key` and attempt: a newer press time replaces the timer): when it fires, settleAttempt turns a still-waiting row into the recoverable error. Armed at the Use press,
 * not only on a redraw: a fill that never answers and never redraws must still end (Codex review on #4926). `at`: when Use was pressed; `later`: setTimeout (a test passes its own).
 */
export function armCheck(timers, key, at, redraw, {now = Date.now(), later = setTimeout, clear = clearTimeout} = {}) {
  const armed = timers.get(key);
  if (armed?.at === at) return;
  if (armed) clear(armed.id);   // a newer Use: the old attempt's timer would fire at the old time and arm nothing for this one (Claude review on #4926)
  const id = later(() => { if (timers.get(key)?.id === id) timers.delete(key); return redraw(); }, Math.max(0, at + CHECK_LIMIT_MS - now));
  timers.set(key, {at, id});
}

/** Pure: whether a Use answer still belongs to the attempt drawn now (its press time `at`); an answer from a superseded attempt is ignored (Codex review on #4926). */
export const isCurrent = (entry, at) => !!entry && entry.at === at;
