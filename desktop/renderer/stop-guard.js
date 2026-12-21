// A Stop drawn where Continue was is held back for a moment, so a double click on Continue cannot stop the work it just started (A129).
const HOLD_MS = 1500;
const pressed = new Map();   // session id -> when its Continue was pressed
/** Notes a press on Continue for the session `id`. */
export const noteContinue = (id, now = Date.now()) => { pressed.set(id, now); };
/** -> how many ms the Stop of session `id` stays off after its Continue (0: pressable now). */
export function stopHeldFor(id, now = Date.now()) {
  const left = HOLD_MS - (now - (pressed.get(id) ?? -Infinity));
  if (left <= 0) { pressed.delete(id); return 0; }
  return left;
}
