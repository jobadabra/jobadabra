// The run rows this computer opened itself, kept only here: a start closes its own quiet runs and never another computer's (lib/run-history.js closeQuiet).
// Why (31 Dec 2026, owner: "Application preparation · Failed · stopped unexpectedly"): two computers shared one Notion and, after an imported profile, one install id; this Mac closed the other's run.
// Invariant: an import drops this file (lib/reset.js stageImport): it says what one computer did, so it never travels. Guard: test/unit/main/run-quiet-closer.test.js.
export const OPENED_FILE = 'opened-rows.json';
const KEPT = 200;
const read = storage => { try { const list = JSON.parse(storage.readText(OPENED_FILE)); return Array.isArray(list) ? list : []; } catch { return []; } };
const keyOf = link => String(link || '').replace(/-/g, '').toLowerCase();

/** A row the engine just opened on this computer. A failed write is left: the row then just stays as the list shows it, unclosed. */
export function noteOpened(storage, link) {
  try { storage.writeText(OPENED_FILE, JSON.stringify([keyOf(link), ...read(storage).filter(one => one !== keyOf(link))].slice(0, KEPT))); } catch { /* see above */ }
}
/** Whether `link`'s row was noted on this computer -> boolean; false too when the list is missing or cannot be read (nothing is closed then). */
export const openedHere = (storage, link) => read(storage).includes(keyOf(link));
