// macOS drops a notification from an app it hasn't allowed (the dev app from `npm start`, a fresh install) without
// a 'failed' event, so the message was lost silently (2 Oct 2026: the 11:00 focus reminder). A notification is only
// "delivered" once it says 'show'; a refusal says 'failed' at once; if nothing came within `ms`, the caller shows the message in the window instead.
// Why (23 Dec 2026, ae): 'show' only says macOS took the notification. Electron holds its object weakly, so one nobody kept could be collected before it
// answered: no 'show' ever, a later click did nothing, and the message was said twice. So it is held here, and the wait is long enough for a busy Mac.
const WAIT_MS = 10000;
const HELD = 50;   // the newest notifications still clickable in Notification Center; older ones are let go
const held = new Set();

/** Watches `note` ({on}) until macOS answers, holding it until it is clicked, closed or refused. Calls one of onShown, onFailed(error) or, after `ms` of silence, onMissing; a 'show' after that calls onLate(ms since sent). */
export function watch(note, {ms = WAIT_MS, onShown, onFailed, onMissing, onLate = () => {}, timer = setTimeout, clear = clearTimeout, now = () => Date.now()}) {
  held.add(note);
  if (held.size > HELD) held.delete(held.values().next().value);
  for (const end of ['click', 'close', 'failed']) note.on(end, () => held.delete(note));
  let done = false, missed = false;
  const sent = now(), handle = timer(() => { if (!done) { done = true; missed = true; onMissing(); } }, ms);
  note.on('show', () => {
    if (!done) { done = true; clear(handle); onShown(); }
    else if (missed) { missed = false; onLate(now() - sent); }
  });
  note.on('failed', error => { if (!done) { done = true; clear(handle); onFailed(error); } });
}
