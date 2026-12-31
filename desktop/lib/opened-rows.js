// The run rows this computer opened itself, kept only here: a start closes its own quiet runs and never another computer's (lib/run-history.js closeQuiet).
// Why (31 Dec 2026, owner: "Application preparation · Failed · stopped unexpectedly"): two computers shared one Notion and, after an imported profile, one install id; this Mac closed the other's run.
// Invariant: an import drops this file (lib/reset.js stageImport): it says what one computer did, so it never travels. Guard: test/unit/main/run-quiet-closer.test.js.
export const OPENED_FILE = 'opened-rows.json';
const KEPT = 200;
const read = storage => { try { const list = JSON.parse(storage.readText(OPENED_FILE)); return Array.isArray(list) ? list : []; } catch { return []; } };
/** The page a Notion address points to -> its 32-character id, which survives a rename (the title slug in front of it changes when a run's row is renamed at the end:
 *  "… Jobs check" -> "… Jobs check, 3 new jobs") and another host or query. Addresses with no id (a store's ref, a test's short one) compare as written. */
export const pageKey = url => {
  const clean = String(url || '').replace(/[?#].*/, '');
  return (/([0-9a-f]{32})$/i.exec(clean.replace(/-/g, ''))?.[1] || clean).toLowerCase();
};

/** A row the engine just opened on this computer. A failed write is left: the row then just stays as the list shows it, unclosed. */
export function noteOpened(storage, link) {
  try { storage.writeText(OPENED_FILE, JSON.stringify([pageKey(link), ...read(storage).filter(one => one !== pageKey(link))].slice(0, KEPT))); } catch { /* see above */ }
}
/** Whether `link`'s row was noted on this computer -> boolean; false too when the list is missing or cannot be read (nothing is closed then). */
export const openedHere = (storage, link) => read(storage).includes(pageKey(link));
