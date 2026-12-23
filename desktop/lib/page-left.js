// What the open page of a held form still needs, in the app's log: how many fields and why each counts (empty, typed, invalid, unticked, no-file), at every change; and a report when the page and the form's own report keep telling two numbers.
// Why (A259, 23 Dec 2026, seen live on 0.9.104): the form's report said nothing was left while the page read here said two, so Send was refused, and the log showed only the first.
// Invariants: counts and the fixed reasons only, never a field's name or value; it decides nothing. Guard: test/unit/main/page-left.test.js.
const REASONS = ['empty', 'typed', 'invalid', 'unticked', 'no-file'];
const WAIT_MS = 5000;   // the form's own report follows a change in the page within a moment: two numbers for longer is a state that cannot be

/** Pure: {left, empty?, typed?, …} for the log, from the page's facts (ready-fill/live.mjs pageFacts). */
export function leftLine(facts) {
  const line = {left: facts.left.length};
  for (const {why} of facts.left) { const reason = REASONS.includes(why) ? why : 'other'; line[reason] = (line[reason] || 0) + 1; }
  return line;
}
/** One live view's watch. `log(line)`; `formDone()`: the form's own report says nothing is left; `alert()`: called once, when the page still says otherwise after WAIT_MS. -> {seen(facts), stop()}. */
export function createLeftWatch({log = () => {}, formDone = () => false, alert = () => {}, setTimer = setTimeout, clearTimer = clearTimeout}) {
  let last = '', left = 0, timer = null, told = false;
  const twoNumbers = () => left > 0 && formDone();
  const look = () => { timer = null; if (!told && twoNumbers()) { told = true; alert(); } };
  return {
    seen(facts) {
      if (!Array.isArray(facts?.left)) return;
      const line = leftLine(facts), key = JSON.stringify(line);
      left = line.left;
      if (key !== last) { last = key; log(line); }
      if (!twoNumbers()) { clearTimer(timer); timer = null; } else if (!timer && !told) { timer = setTimer(look, WAIT_MS); timer?.unref?.(); }
    },
    stop() { clearTimer(timer); timer = null; },
  };
}
