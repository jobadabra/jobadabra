// The look at each form an earlier run of the app held, one per form however often it is asked for: the start-up sweep and the hidden browser's polls share it, and a poll goes on with the forms already looked at.
// Why (27, 21 Dec 2026, the owner's restart to 0.9.85): nothing opened until all 7 kept forms were read, saved and claimed, 51 s after the first one was ready to open.
// Invariant: a form whose look is under way (`pending`) is never handed to the browser: what the store holds of it (a press, a Stop) is not known yet. Guard: test/unit/main/start-checks.test.js.

const PATIENCE_MS = 1500;   // a poll waits this long, so a quick store still answers with every form at once

/** `check(item)` -> the state handed over, or null. -> {all(items) -> their answers in order, some(items): resolves when all are looked at or the patience is over, pending(id)}. */
export function createStartChecks({check, patience = PATIENCE_MS}) {
  const out = new Map();
  const one = item => {
    if (!out.has(item.id)) out.set(item.id, Promise.resolve().then(() => check(item)).finally(() => out.delete(item.id)));
    return out.get(item.id);
  };
  const all = items => Promise.all(items.map(one));
  async function some(items) {
    if (!items.length) return;
    let timer;
    await Promise.race([all(items), new Promise(done => { timer = setTimeout(done, patience); })]);
    clearTimeout(timer);
  }
  return {all, some, pending: id => out.has(id)};
}
