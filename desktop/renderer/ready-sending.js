// Which saved forms of Ready to send had their Submit pressed in the drawer just now, so their row says "Sending…" until the store hears the page's answer (owner, 18 Dec 2026,
// via coordinator 27, "Only forward": "I expect it to stay there while it's being sent and then to move directly to Sent"). Pure, in memory only; a reload forgets it.
const SENDING_MS = 2 * 60000;   // a press whose page never answers stops saying Sending… after this; its state then says what it waits on
const pressed = new Map();   // session id -> when its Submit was pressed

/** Marks `id` as sending from `at` (ms). */
export function markSending(id, at = Date.now()) { pressed.set(String(id), at); }
/** The application goes on (Continue): it keeps its id, so an earlier press of its Submit no longer says Sending…. */
export const endSending = id => pressed.delete(String(id));
/** When `id`'s Submit was pressed (ms) while it still counts as sending; 0 otherwise. */
export const sendingSince = (id, now = Date.now()) => (sending(id, now) ? pressed.get(String(id)) : 0);
/** Whether `id`'s Submit was pressed less than two minutes before `now`. */
export function sending(id, now = Date.now()) {
  const at = pressed.get(String(id));
  if (at === undefined) return false;
  if (now - at < SENDING_MS) return true;
  pressed.delete(String(id));
  return false;
}
