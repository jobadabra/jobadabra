// The headers every request to our own site carries: the installation's key and, once this computer has one, the secret it made for itself (lib/device-proof.js registers it).
// Invariants: the secret goes only to our site, only as this header, only beside the installation's own JPF1 key; never into a URL, a log, a setting, the engine's environment or a repository.
// Design: an export of the person's data WITH their keys carries it, like the installation's own key (lib/system-handlers.js exportProfile): that is how a person moves to a new computer, and the site keeps
// the first secret, so a new computer without it would be refused. An export without keys never has it.
// Guard: test/guards/safety/device-secret.test.js.
export const DEVICE_SECRET = 'DEVICE_SECRET';   // its name in the app's encrypted store (lib/storage.js)
const SECRET = /^[0-9a-f]{64}$/;

/** This computer's secret, or '' (none made yet, or the store cannot open it now). */
export const deviceSecret = storage => { const kept = String(storage.secret?.(DEVICE_SECRET) || ''); return SECRET.test(kept) ? kept : ''; };

/** The headers for one request to our site with `key`. */
export function siteHeaders(storage, key) {
  const secret = /^JPF1\./.test(key || '') ? deviceSecret(storage) : '';
  return {'x-api-key': key, ...(secret ? {'x-device-secret': secret} : {})};
}
