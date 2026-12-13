// One word that a saved answer or detail changed, from the four functions that write one (lib/contact.js save, lib/profile-sections.js save, lib/questions.js answerAll and remember), so every way to give an answer is heard: the queue,
// Profile, a form, the CV, the desktop AI.
// Why (13 Dec 2026, seen in the staging app): six jobs lacked the same two answers; after both were saved only the job that was open moved to "Can be applied automatically", because only its own drawer asked again.
// Invariant: a listener never delays or fails a save. Guard: test/unit/main/saved-answers.test.js.

const WAIT_MS = 1200;   // a person saves several in a row: one comparison after the last
const listeners = new WeakMap();

/** Hears the saves of `storage`: `compare()` runs once, WAIT_MS after the last of them, never twice at a time; a save during a run starts one more. */
export function onAnswerSaved(storage, compare, {wait = WAIT_MS, later = setTimeout, drop = clearTimeout} = {}) {
  let timer = null, running = false, again = false;
  const run = async () => {
    timer = null;
    if (running) { again = true; return; }
    running = true;
    try { await compare(); } catch { /* the stored checks stay as they were; the next save or look compares them */ }
    running = false;
    if (again) { again = false; heard(); }
  };
  const heard = () => { drop(timer); timer = later(run, wait); timer?.unref?.(); };
  listeners.set(storage, heard);
}

/** An answer or a detail of `storage` was written. Never throws. */
export function answerSaved(storage) { listeners.get(storage)?.(); }
