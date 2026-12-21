// Where the person's Send of an application is, for its row and drawer: {step: 'checking' (its page is read again) | 'pressing' (the click is on its way) | 'waiting' (clicked, the site has not answered), at (the press), since (this step)}, ms.
// Why (owner, 21 Dec 2026, on a Send that said nothing for tens of seconds: "He should see the progress/status always"). In memory only: after a restart a pressed run says for itself what it waits on.
const sends = new Map();   // session id -> its step
const held = new WeakSet();   // the 'waiting' steps already shown on a run that was `submitting`

/** Sets `id`'s step; null when its Send is over. */
export function setSend(id, send) { if (send) sends.set(String(id), send); else sends.delete(String(id)); }
/** The stored run of session `id` as the window gets it, with `send` while there is one: a clicked one waits only while the run is `submitting`, and is forgotten once the run has left it. */
export function withSend(id, background) {
  const key = String(id), send = background && sends.get(key);
  if (!send) return background || null;
  if (send.step === 'waiting') {
    if (background.state !== 'submitting') {
      if (held.has(send)) sends.delete(key);   // answered: a later submit of the same application never shows this one's times. Not yet `submitting`: the click's own state is still on its way here
      return background;
    }
    held.add(send);
  }
  return {...background, send};
}
