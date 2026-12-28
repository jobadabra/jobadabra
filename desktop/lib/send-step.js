// Where the person's Send of an application is before its click is done, for its row and drawer: {step: 'checking' (its page is read again) | 'pressing' (the click is on its way), at (the press), since (this step)}, ms.
// Once clicked, the stored run says it itself: `submitting`, with its `submittedAt`. So a step ends with its Send, however that ends, and none outlives it.
// Why (owner, 21 Dec 2026, on a Send that said nothing for tens of seconds: "He should see the progress/status always"). In memory only.
const sends = new Map();   // session id -> its step

/** Sets `id`'s step; null when its Send is over. */
export function setSend(id, send) { if (send) sends.set(String(id), send); else sends.delete(String(id)); }
// What the person waited (A298, 24 Dec 2026: a 63 s Send nobody could account for): the store's own calls run one Python process each, so their time is counted and named beside each wait.
let stored = 0;   // ms of store calls since the app started
const unsaid = new Map();   // session id -> what runs when the window is first given its run as Sent
/** One store call ended after `ms` milliseconds (lib/store/engine.js): added to the running total; returns nothing. */
export const storeTook = ms => { stored += ms; };
/** -> milliseconds spent in store calls since the app started; the difference of two reads is what the store took between them (calls of other work in that time count too). */
export const storeMs = () => stored;
/** Runs `told` once, when the window is first given session `id`'s run as Sent (withSend); a later Send of the same session replaces it. In memory: a quit drops it, and only that log line is lost. */
export const whenSaidSent = (id, told) => unsaid.set(String(id), told);
/** A Send that did not go out: its `whenSaidSent` line is dropped, so a later Sent of the session does not log this try's time. */
export const forgetSaidSent = id => { unsaid.delete(String(id)); };

/** The stored run of session `id` as the window gets it, with `send` while a Send of it is at work. */
export function withSend(id, background) {
  if (background?.state === 'receipt_confirmed') { unsaid.get(String(id))?.(); unsaid.delete(String(id)); }
  const send = background && sends.get(String(id));
  return send ? {...background, send} : background || null;
}
