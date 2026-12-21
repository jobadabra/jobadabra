// Where the person's Send of an application is before its click is done, for its row and drawer: {step: 'checking' (its page is read again) | 'pressing' (the click is on its way), at (the press), since (this step)}, ms.
// Once clicked, the stored run says it itself: `submitting`, with its `submittedAt`. So a step ends with its Send, however that ends, and none outlives it.
// Why (owner, 21 Dec 2026, on a Send that said nothing for tens of seconds: "He should see the progress/status always"). In memory only.
const sends = new Map();   // session id -> its step

/** Sets `id`'s step; null when its Send is over. */
export function setSend(id, send) { if (send) sends.set(String(id), send); else sends.delete(String(id)); }
/** The stored run of session `id` as the window gets it, with `send` while a Send of it is at work. */
export function withSend(id, background) {
  const send = background && sends.get(String(id));
  return send ? {...background, send} : background || null;
}
