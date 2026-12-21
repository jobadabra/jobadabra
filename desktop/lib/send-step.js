// Where the person's Send of an application is, for its row and drawer: {step: 'checking' (its page is read again) | 'pressing' (the click is on its way) | 'waiting' (clicked, the site has not answered), at (the press), since (this step)}, ms.
// Why (owner, 21 Dec 2026, on a Send that said nothing for tens of seconds: "He should see the progress/status always"). In memory only: after a restart a pressed run says for itself what it waits on.
const sends = new Map();   // session id -> its step

/** Sets `id`'s step; null when its Send is over. */
export function setSend(id, send) { if (send) sends.set(String(id), send); else sends.delete(String(id)); }
/** The stored run of session `id` as the window gets it, with `send` while there is one: a clicked one waits only while the run is `submitting`. */
export function withSend(id, background) {
  const send = background && sends.get(String(id));
  return send && (send.step !== 'waiting' || background.state === 'submitting') ? {...background, send} : background || null;
}
