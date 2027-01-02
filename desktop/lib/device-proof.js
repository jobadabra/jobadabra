// This computer makes one random secret, keeps it in the app's encrypted store and registers it at our site once (POST /api/install-proof, jobadabra-web shared/install-proof.js).
// Invariants: a secret that is there but cannot be opened now is never replaced (the site keeps the first one); it is registered only after it was read back from the store; a refusal is asked again after a
// day, a site that does not answer at the next hourly look; never in a demo, a twin or a test run. Guard: test/guards/safety/device-secret.test.js.
import crypto from 'node:crypto';
import {DEVICE_SECRET, deviceSecret, siteHeaders} from './device-secret.js';
import {log as appLog} from './log.js';
import {installKey, SITE_BASE} from './notify-channel.js';
import {takeOwnNumber} from './own-install.js';
import {siteOffForUser} from './recipes.js';
import {isTwin} from './twin.js';

const SECOND = 1000, HOUR = 3600 * SECOND, DAY = 24 * HOUR, SLOW_MS = 10 * SECOND, FIRST_MS = 20 * SECOND;
const ROUTE = '/api/install-proof';   // docs/site-routes.json
let asking = null;

/** Makes the secret when there is none -> the secret, or '' when the store cannot open or keep it. */
function made(storage) {
  const kept = deviceSecret(storage);
  if (kept) return kept;
  if (storage.unreadableSecrets?.().includes(DEVICE_SECRET)) return '';
  storage.setSecret(DEVICE_SECRET, crypto.randomBytes(32).toString('hex'));
  return deviceSecret(storage);
}

async function ask(storage, {fetcher, now, log, again}) {
  const key = installKey(storage), install = key.split('.')[1] || '', last = storage.settings().deviceProof;
  if (!install) return 'no key';
  if (!again && last?.install === install && last.state === 'registered' && deviceSecret(storage)) return 'registered';
  if (last?.install === install && last.state === 'refused' && now() - last.at < DAY) return 'refused';
  if (!made(storage)) { log('site', 'this computer\'s secret cannot be kept or opened', {}); return 'no secret'; }
  const {status} = await fetcher(`${SITE_BASE}${ROUTE}`, {method: 'POST', headers: siteHeaders(storage, key), signal: AbortSignal.timeout(SLOW_MS)});
  const state = status === 200 ? 'registered' : status === 409 ? 'refused' : '';
  log('site', `this computer ${state === 'registered' ? 'is registered' : 'was not registered'}`, {status});
  if (state) storage.saveSettings({deviceProof: {install, state, at: now()}});
  return state || 'no answer';
}

/** Registers this computer when it is not yet -> 'registered' | 'refused' (another one is) | 'no key' | 'no secret' | 'no answer' | 'off'. One ask at a time; never throws.
 *  `again`: the site just said that it has no registration, so an earlier "registered" kept here does not count (the site keeps the first secret: asking twice with the same one is fine). */
export function registerDevice(storage, {fetcher = globalThis.fetch, now = Date.now, log = appLog, again = false} = {}) {
  if (siteOffForUser() || isTwin()) return Promise.resolve('off');
  asking ||= ask(storage, {fetcher, now, log, again}).catch(error => { log('site', 'registering this computer failed', {error: String(error?.name || 'error')}); return 'no answer'; }).finally(() => { asking = null; });
  return asking;
}

/** Registers; refused, this computer takes its own number (lib/own-install.js) and registers that. Never throws. */
export async function prove(storage, options = {}) {
  const {fetcher = globalThis.fetch, log = appLog} = options;
  if (await registerDevice(storage, options) !== 'refused') return;
  try {
    if (!await takeOwnNumber(storage, {fetcher})) return;
    log('site', 'this computer was a copy of another: it has its own number now', {});
    await registerDevice(storage, options);
  } catch (error) { log('site', 'taking an own number failed', {error: String(error?.name || 'error')}); }
}

/** Soon after the start, then every hour until it is done (a new installation gets its key later). */
export function startDeviceProof(storage) {
  setTimeout(() => prove(storage), FIRST_MS).unref();
  setInterval(() => prove(storage), HOUR).unref();
}
