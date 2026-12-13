// The Chrome extension's state, decided once here so the card, its pill and the "finish connecting" alert can never
// disagree. Two facts go in: whether a browser has the extension (lib/extension-install.js reads the browser's own
// profile — instant, and true even with Chrome closed) and when it last reported in (every 30 s; only a fresh report
// says the app can fill a form right now). Free of the DOM, like renderer/ai-engine-view.js, so tests can check it.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {ownKeys} from './ai-engine-view.js';
import {ENGINE_IDS} from './ai-engines.js';
// Each service's last live check, kept on this computer by Settings (pages/settings.js): the name and the one reader of that record.
export const SERVICE_CACHE = 'serviceChecks';
/** The kept record ({google, gmail, extension, …}), or null before the first check or when it cannot be read. */
export const lastChecks = () => { try { return JSON.parse(globalThis.localStorage.getItem(SERVICE_CACHE) || 'null'); } catch { return null; } };
export const FRESH_MS = 90 * 1000;

// known: false only until the app has read the browser's profile — a moment, not the old 60 s grace.
// installed: the copies the browsers have, newest first. seen: {at, version} of its last report, or null.
// browserRunning: whether a browser that has it is up (null when that isn't known, e.g. the answer kept from before).
// justStarted: the window opened moments ago; the app keeps the last report in memory only, so an installed copy that has not reported
// since the start is still being checked (it reports within 30 s), not "not connected".
export function extensionState({known = true, installed = [], seen = null, browserRunning = null, now = Date.now(), justStarted = false} = {}) {
  const copy = installed[0] || null;
  const fresh = !!seen && now - (seen.at || 0) < FRESH_MS;
  if (!known) return {state: 'checking', checking: true, on: false, version: '', words: t('helpers.checking')};
  if (!seen && copy?.enabled && browserRunning !== false && justStarted) return {state: 'checking', checking: true, on: false, version: '', words: t('helpers.checking')};
  if (fresh) return {state: 'connected', checking: false, on: true, version: seen.version || copy?.version || '', words: t('helpers.connected')};
  if (copy && !copy.enabled) return {state: 'off', checking: false, on: false, version: copy.version || '', words: t('helpers.installedOff')};
  if (copy && browserRunning === false) return {state: 'closed', checking: false, on: false, version: copy.version || '', words: t('helpers.installedOpen')};
  if (copy) return {state: 'idle', checking: false, on: false, version: copy.version || '', words: t('helpers.installedIdle')};
  return {state: 'absent', checking: false, on: false, version: '', words: t('helpers.notConnected')};
}

// The window's first 40 s: long enough for the extension's first 30 s report after the app starts.
export const START_REPORT_MS = 40 * 1000;
export const justStarted = () => (globalThis.performance?.now?.() ?? Infinity) < START_REPORT_MS;
// The state from a record (installed copies, last report, browser up), live or kept (settings.js serviceChecks). A kept record is judged
// at the time it was taken (record.at): Connected six hours ago is still the last known state, the first paint shows it.
export const extensionFrom = (record, {justStarted: started = false} = {}) => ({...extensionState({known: !!record, installed: record?.installed || [],
  seen: record?.seen || null, browserRunning: record?.browserUp ?? null, now: record?.at ?? Date.now(), justStarted: started}), standing: record?.standing || ''});   // standing: up to date or not (lib/extension-update.js)
// The AI card of Settings → Connections: on only while the key works. keyBad = the provider refused the saved key (state().aiKeyBad, lib/ai-key-health.js).
export const aiService = (ready, keyBad) => ({on: !!ready && !keyBad, words: ready && keyBad ? t('helpers.keyRefused') : ''});
/**
 * Which AI the person is using, for the words after "Connected ·" on the AI row: a plan or another company's key (ai-engines.js ids), 'api' (a Claude key they saved) | 'free' (Free AI's token in the Anthropic key slot).
 * state: the window's state ({settings, secrets, ownSecrets}). Why (7 Nov 2026, #3459): the row named every engine that is not a plan "Anthropic API key", while the key slot (ownKeys, lib/secrets.js)
 * said "Not set" for Free AI's token; both now read the person's own keys.
 */
export const aiSource = state => {
  const engine = state?.settings?.aiEngine;
  if (engine !== 'api' && ENGINE_IDS.includes(engine)) return engine;
  return ownKeys(state).ANTHROPIC_API_KEY ? 'api' : 'free';
};
// One key row of Connections → AI ([data-secret]): "✓ Connected", "Not set", or, for the one key the provider turned down (aiKeyBad = that key's name), "Key refused",
// or "No credits left" when why is 'credits' (state().aiKeyWhy; owner, 11 Dec 2026).
export const keyRow = (secret, isSet, keyBad, why = 'refused') => {
  const refused = !!isSet && !!keyBad && secret === keyBad;
  return {text: refused ? t(why === 'credits' ? 'helpers.keyNoCredits' : 'helpers.keyRefused') : isSet ? t('helpers.connectedTick') : t('helpers.notSet'), on: !!isSet && !refused};
};
