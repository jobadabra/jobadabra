// Whether the page of an application the hidden browser handed over is still open, for the rows of Needs you: the drawer asks the app the same (livePage, pages/session-live.js), so both name one step.
// Why (sa, 20 Dec 2026): a check whose page was closed said "Solve the check" in the list while the drawer said "Fill it again": there was no page left to solve it on.
// Invariant: only a clear "no such page" counts as closed; a browser that does not answer, and the demo app (it has no hidden browser), leave the row as it was.
import {formGone} from '../handed-words.js';

const AGAIN_MS = 15000;   // a page rarely closes by itself; the list is drawn every few seconds
const seen = new Map();   // session id -> {open, at}
const heldPage = item => !!item.background && ['needs_user_handoff', 'manual_submit_required', 'ready_for_review'].includes(item.background.state) && !formGone(item.background);   // words-ok: our own state ids
/** The latest known availability of this session's local held page. Null means no definitive report. */
export const heldPageOpen = item => heldPage(item) ? seen.get(item.id)?.open ?? null : null;
/** Whether `item`'s held page is known to be closed. */
export const pageClosed = item => heldPageOpen(item) === false;
/** Asks for the pages of `list` not asked lately; `changed` runs once when an answer differs from what the rows show. */
export async function askHeldPages(list, changed, now = Date.now) {
  const held = list.filter(heldPage), ids = new Set(held.map(item => item.id));
  for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);   // filling again, sent or removed: asked anew the next time it is handed over
  const due = held.filter(item => now() - (seen.get(item.id)?.at || 0) >= AGAIN_MS);
  if (!due.length) return;
  for (const item of due) seen.set(item.id, {open: seen.get(item.id)?.open ?? null, at: now()});
  const answers = await Promise.all(due.map(async item => [item.id, await Promise.resolve(window.pilot.livePage?.(item.id)).catch(() => null)]));
  let differs = false;
  for (const [id, answer] of answers) {
    const before = seen.get(id);
    if (!before || typeof answer?.open !== 'boolean' || answer.demo) continue;
    if ((before.open === false) !== (answer.open === false)) differs = true;
    seen.set(id, {...before, open: answer.open});
    // Why (21 Dec 2026): the row also distinguishes a page first confirmed open from one it has yet to verify.
    if (before.open === null && answer.open === true) differs = true;
  }
  if (differs) changed();
}
