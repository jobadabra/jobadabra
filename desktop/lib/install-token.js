// The one way the app gets this install's site token for a purpose ('ai', 'report', 'recipes', 'index', 'trial'): asked once and kept (an install's token never
// changes), one ask at a time, and after a refusal (the site's per-address daily limit, 429) not asked again before the next UTC day.
// 17-18 Oct 2026: the app asked again on every call and retried at once; ~1 ask a second from this Mac used up the day's 20 'ai' tokens and the
// owner's Ready to send card stayed hidden. 'trial' is the repo key an Always-on repo holds (JPT1.…): the site mints it only on `proof`, the install's own AI key, sent as x-api-key (ai-free.js ensureRepoKey). Callers: ai-free.js, ready-site.js, plan.js, report-upload.js, recipes.js. Guard: test/unit/main/install-token.test.js.
import {siteHeaders} from './device-secret.js';

const KEPT = 'siteTokens', WAIT = 'siteTokenWait';
const LEGACY = {report: 'reportToken', recipes: 'recipesToken'};   // where these two were kept before: read once, so no install asks again
const asking = new Map();

const nextUtcDay = at => { const day = new Date(at); return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1); };

// -> the kept token for this install and purpose, or ''.
export function keptToken(storage, install, purpose) {
  const settings = storage.settings();
  const kept = settings[KEPT]?.[purpose] || settings[LEGACY[purpose]];
  return kept?.install === install && kept.value ? kept.value : '';
}

// A kept token the site refused (401: a token from before a key change): dropped, so the next call asks for a new one once.
export function forgetToken(storage, purpose) {
  const {[purpose]: _gone, ...rest} = storage.settings()[KEPT] || {};
  storage.saveSettings({[KEPT]: rest, ...(LEGACY[purpose] ? {[LEGACY[purpose]]: null} : {})});
}

/** -> whether the site refused this purpose for today (its daily limit, 429): asking again before the next UTC day gets no token, so "check your connection" would be wrong. */
export const refusedToday = (storage, purpose, now = Date.now()) => (storage.settings()[WAIT]?.[purpose] || 0) > now;

// The AI key as the app's encrypted store holds it (Built-in AI's slot, or the copy beside a person's own key): `JPF1.<install>.<token>`. -> this install's token, or ''.
const SLOTS = ['ANTHROPIC_API_KEY', 'JOBADABRA_TRIAL_KEY'];
const slotToken = (storage, install) => SLOTS.map(name => String(storage.secret?.(name) || '')).find(key => key.startsWith(`JPF1.${install}.`))?.slice(`JPF1.${install}.`.length) || '';

// base: the site's origin; proof: the install's own AI key (purpose 'trial' only); fresh: the site refused the kept token, so ask for a new one, and the kept one is replaced only when a new one came.
// -> the token, or '' (refused, offline, or waiting for tomorrow after a refusal). Never throws.
export async function installToken(storage, install, purpose, {base, fetcher = globalThis.fetch, now = Date.now, proof = '', fresh = false} = {}) {
  const kept = fresh ? '' : keptToken(storage, install, purpose) || (purpose === 'ai' ? slotToken(storage, install) : '');
  if (kept) return kept;
  if ((storage.settings()[WAIT]?.[purpose] || 0) > now()) return '';
  const key = `${install}:${purpose}`;
  if (!asking.has(key)) asking.set(key, (async () => {
    try {
      const response = await fetcher(`${base}/api/install-token`, {method: 'POST', headers: {'Content-Type': 'application/json', ...(proof ? siteHeaders(storage, proof) : {})}, body: JSON.stringify(purpose === 'recipes' ? {install} : {install, purpose})});
      const body = await response.json().catch(() => ({}));
      const token = body.token || (purpose === 'trial' && /^JPT1\.[0-9a-f]{32}\.[0-9a-f]+$/.test(body.key || '') ? body.key : '');   // the repo key comes back as `key`, and only a JPT1 one is kept
      if (response.ok && token) {
        // Why (3 Nov 2026, Gitar on #3122): the repo key has ONE copy, the encrypted secret the caller stores (ai-free.js ensureRepoKey); the plain settings file never holds it.
        if (purpose !== 'trial') storage.saveSettings({[KEPT]: {...storage.settings()[KEPT], [purpose]: {install, value: String(token)}}});
        return String(token);
      }
      if (response.status === 429) storage.saveSettings({[WAIT]: {...storage.settings()[WAIT], [purpose]: nextUtcDay(now())}});
      return '';
    } catch { return ''; }   // offline: the next call asks again
    finally { asking.delete(key); }
  })());
  return asking.get(key);
}
