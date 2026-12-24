// What the person last read of a form in Ready to send, kept over a restart of the app: one short mark per answer, never its words, so the review can say which answers are really different now.
// Why (A293, 24 Dec 2026, the owner's restart to 0.9.109): the page was read while the reopened form was still empty, so all 7 answers put back a moment later said "Changed since you read it".
// Guard: test/unit/renderer/ready-review.test.js.
const KEY = 'jobadabra.read-answers', KEEP = 40;   // the forms read last; an older one is simply unread again

/** Pure: a short mark of `value`: the same for the same words. It only tells two answers apart. */
function markOf(value) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const letter of String(value ?? '')) { const code = letter.codePointAt(0); a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677); }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
/** Pure: the marks of `rows` by question: its words and which of them it is, never the page's id, which a site gives anew at each load. -> Map(key -> {label, mark}). */
export function marksOf(rows) {
  const times = new Map(), out = new Map();
  for (const {label, value} of rows) {
    const nth = (times.get(label) || 0) + 1;
    times.set(label, nth);
    out.set(markOf(`${nth}\n${label}`), {label, mark: markOf(value)});
  }
  return out;
}
const all = storage => { try { return JSON.parse(storage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
/** What the person last read of `session`'s form: Map(key -> mark), or null when it was never read here. */
export function lastRead(session, storage = globalThis.localStorage) {
  const kept = all(storage)[session];
  return kept ? new Map(Object.entries(kept)) : null;
}
/** Keeps what the person read of `session`'s form: `marks` a Map(key -> mark). */
export function keepRead(session, marks, storage = globalThis.localStorage) {
  const {[session]: _before, ...others} = all(storage);
  try { storage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(others).slice(1 - KEEP), [session, Object.fromEntries(marks)]]))); } catch { /* not remembered: nothing is marked after a restart */ }
}
