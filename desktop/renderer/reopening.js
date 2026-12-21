// Which closed forms the person pressed Continue (or Fill it again) on just now: their row and drawer say the form is being opened from the press on, not only once the store has answered.
// Why (21 Dec 2026, seen live, A60): the store took ~13 s, and meanwhile the drawer said "The form closed" with a Continue that a redraw made pressable again. Pure, in memory only; a reload forgets it.
const pressed = new Set();   // session ids

/** Runs `work` with `id` said to be opening, until it settles. -> what `work` returns; its throw passes on. */
export async function whileReopening(id, work) {
  pressed.add(String(id));
  try { return await work(); } finally { pressed.delete(String(id)); }
}
/** Whether `id`'s press is still at work (whileReopening): true from the press until the app has answered or refused. */
export const reopening = id => pressed.has(String(id));
/** `item` as its drawer draws it while it opens: not started yet, reopened by the person's press when something was kept (live-card.js waitingCard). Any other item as it is. */
export const asReopening = item => (item?.background && reopening(item.id)
  ? {...item, background: {...item.background, state: 'queued', reason: '', manualOverride: false, waitsForSlot: false, restored: item.background.kept === true, pressed: true}} : item);
