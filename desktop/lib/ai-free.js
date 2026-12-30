// Free AI (owner, 16 Oct 2026): the engine for people with no key. The app's Anthropic SDKs (JS and the Python pipeline) are pointed at our website
// (ANTHROPIC_BASE_URL), which answers with an open model on Cloudflare Workers AI (site/src/free-ai.js). The "API key" is JPF1.<install>.<token>,
// the install's own token for purpose "ai"; no account, no founder key, nothing on this Mac from Cloudflare. An own key saved later → back to Anthropic directly.
import '../i18n/setup-notices.js';
import {withDisplay} from '../i18n/display-values.js';
import {installId} from './pool-share.js';
import {siteBase} from './cloud-test.js';
import {siteOffForUser} from './recipes.js';
import {installToken} from './install-token.js';
import {log as appLog} from './log.js';

export const FREE_BASE = `${siteBase()}/api/ai`;   // the real site, but in the cloud test (lib/cloud-test.js)

// Our own keys: Free AI's JPF1.… and the founder/friend key (JP1.…) older apps used for the $1 credit.
export const isFreeKey = key => /^JPF?1\./.test(String(key || ''));

// Settings written by the credit (`aiTrial`) count as Free: those installs move over when the app starts (migrate).
export const isOn = settings => !!(settings?.aiFree || settings?.aiTrial);

// Point this process's Anthropic SDK at Free AI, or back at Anthropic.
export function apply(settings, env = process.env) {
  if (isOn(settings)) env.ANTHROPIC_BASE_URL = FREE_BASE;
  else delete env.ANTHROPIC_BASE_URL;
  // The end-to-end journey (desktop/e2e) sends the app's own AI calls through its test proxy, as lib/pipeline.js does for the engine.
  if (env.JOBADABRA_E2E && env.JOBADABRA_E2E_AI_BASE_URL) env.ANTHROPIC_BASE_URL = env.JOBADABRA_E2E_AI_BASE_URL;
  // The same for the OpenAI SDK (it follows OPENAI_BASE_URL): the e2e meters and replays the app's OpenAI calls too. Never set for a user.
  if (env.JOBADABRA_E2E && env.JOBADABRA_E2E_OPENAI_BASE_URL) env.OPENAI_BASE_URL = env.JOBADABRA_E2E_OPENAI_BASE_URL;
}

// Turn Free AI on: mint this install's token, keep JPF1.<install>.<token> as the Anthropic key. -> {ok, error?}
export async function start(storage, env = process.env, fetcher = globalThis.fetch) {
  // The end-to-end journey on CI's Free AI relay (desktop/e2e, lib/engine.mjs freeAi): the relay hands its own JPF1 key, so the Free card is pressed as a person
  // would, and the website is never asked. Never set for a user (the variable alone, without JOBADABRA_E2E, changes nothing).
  const relayKey = env.JOBADABRA_E2E && isFreeKey(env.JOBADABRA_E2E_FREE_AI_KEY) ? env.JOBADABRA_E2E_FREE_AI_KEY : '';
  const slot = storage.secret('ANTHROPIC_API_KEY') || '';
  const kept = [slot, storage.secret(TRIAL_KEY)].find(key => /^JPF1\./.test(key || ''));   // this install's token from an earlier Free AI: going back is instant (8 Dec 2026)
  if (slot && !isFreeKey(slot)) storage.setSecret(OWN_KEY, slot);   // the person's own key stays for the way back (owner, 8 Dec 2026: "Never delete the previous AI's token")
  if (relayKey) storage.setSecret('ANTHROPIC_API_KEY', relayKey);
  else if (kept) storage.setSecret('ANTHROPIC_API_KEY', kept);
  else if (siteOffForUser()) return withDisplay({ok: false, error: 'This is not a regular install, so Built-in AI is not asked.'}, 'setupNotice.freeNotRegular');
  else try {
    const install = installId(storage);
    const token = await installToken(storage, install, 'ai', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher});
    if (!token) return withDisplay({ok: false, error: 'Built-in AI could not start just now. Check your connection and try again.'}, 'setupNotice.freeStartFailed');
    storage.setSecret('ANTHROPIC_API_KEY', `JPF1.${install}.${token}`);
  } catch { return withDisplay({ok: false, error: 'Built-in AI could not start just now. Check your connection and try again.'}, 'setupNotice.freeStartFailed'); }
  storage.saveSettings({aiFree: true, aiTrial: false, aiEngine: 'api'});   // Free IS the Anthropic API engine: an earlier Codex/OpenAI/CLI pick must not stay in charge
  apply(storage.settings(), env);
  return {ok: true};
}

/**
 * One run's environment for Built-in AI, the AI in Settings left as it is (owner, 14 Dec 2026: "Use Built-in AI for this search", only on the person's press; "Never switch by itself").
 * -> {ok: true, env} for that run alone, or start()'s refusal words. The install's token is kept for the next time; the person's own key and engine are never touched.
 */
export async function oneRun(storage, env = process.env, fetcher = globalThis.fetch) {
  const kept = [storage.secret('ANTHROPIC_API_KEY'), storage.secret(TRIAL_KEY)].find(key => /^JPF1\./.test(key || ''));
  const failed = () => withDisplay({ok: false, error: 'Built-in AI could not start just now. Check your connection and try again.'}, 'setupNotice.freeStartFailed');
  let token = kept || (env.JOBADABRA_E2E && isFreeKey(env.JOBADABRA_E2E_FREE_AI_KEY) ? env.JOBADABRA_E2E_FREE_AI_KEY : '');
  if (!token && siteOffForUser()) return withDisplay({ok: false, error: 'This is not a regular install, so Built-in AI is not asked.'}, 'setupNotice.freeNotRegular');
  if (!token) {
    const install = installId(storage), minted = await installToken(storage, install, 'ai', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher}).catch(() => '');
    if (!minted) return failed();
    token = `JPF1.${install}.${minted}`;
    storage.setSecret(TRIAL_KEY, token);
  }
  return {ok: true, env: {JOBADABRA_AI_ENGINE: 'api', JOBADABRA_AI_FALLBACK: '', ANTHROPIC_API_KEY: token,
    ANTHROPIC_BASE_URL: (env.JOBADABRA_E2E && env.JOBADABRA_E2E_AI_BASE_URL) || FREE_BASE}};
}

// Built-in AI is the person's chosen AI and its key cannot be read here: never saved, or sealed for another computer (an import without keys).
const chosen = settings => (settings.aiEngine || 'api') === 'api';
const keyLost = storage => !!storage.settings().aiFree && chosen(storage.settings()) && !storage.secret('ANTHROPIC_API_KEY');
// An install that had the $1 credit, with no other AI picked and no key of the person's own in the slot.
const creditToMove = storage => { const settings = storage.settings(), slot = storage.secret('ANTHROPIC_API_KEY') || '';
  return !!settings.aiTrial && !settings.aiFree && chosen(settings) && (!slot || isFreeKey(slot)); };
// What the app may do by itself, asked afresh each time: a choice made meanwhile ends it.
const wanted = storage => keyLost(storage) || creditToMove(storage);

// The app's own key into the slot, for a start nobody pressed (a press goes through start()). The person's own key stays as it is.
// Why (30 Dec 2026, Codex on #5450): whether it is still wanted is asked after the website answered and right before anything is saved, so another AI picked
// or a key entered while we asked wins. The credit's move used start(), which saved Built-in AI over a choice made since the app started.
async function renew(storage, env, fetcher) {
  let key = [storage.secret('ANTHROPIC_API_KEY'), storage.secret(TRIAL_KEY)].find(each => /^JPF1\./.test(each || ''));
  if (!key) {
    if (siteOffForUser()) return {ok: false};
    const install = installId(storage);
    const token = await installToken(storage, install, 'ai', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher});
    key = token ? `JPF1.${install}.${token}` : '';
  }
  if (!key || !wanted(storage)) return {ok: false};
  storage.keepUnopened('ANTHROPIC_API_KEY');   // what this computer cannot open is put aside, never destroyed
  storage.setSecret('ANTHROPIC_API_KEY', key);
  if (storage.settings().aiTrial) storage.saveSettings({aiFree: true, aiTrial: false, aiEngine: 'api'});   // the credit's setting becomes Free AI's
  apply(storage.settings(), env);
  return {ok: true};
}

// At start-up (so also right after an import, which restarts the app): an install that had the $1 credit (a JP1.… key) gets its Free AI token, silently; so does one
// on Built-in AI whose key slot cannot be read here. Never throws.
// Why (29 Dec 2026, owner's computer): an import without keys kept "Built-in AI" chosen but its key sealed for another computer, and the app said "AI is not connected"
// for good. The key is the app's own, not the person's, so the app makes it again. Another chosen AI is never switched (`aiEngine`).
export async function migrate(storage, env = process.env, fetcher = globalThis.fetch) {
  try {
    if (!wanted(storage)) return {ok: true, moved: false};
    const lost = keyLost(storage), result = await renew(storage, env, fetcher);
    appLog('ai', 'Built-in AI asked for', {ok: result.ok, decidedBy: lost ? 'the app: Built-in AI is chosen and its key cannot be read here' : 'the app: the old $1 credit moves over'});
    return {...result, moved: result.ok};
  } catch (error) {
    appLog('ai', 'Built-in AI asked for', {ok: false, error: error?.name || 'error'});   // the name only: a message could carry a key
    return {ok: false, moved: false};
  }
}

// The waits between asks while there is no key (offline at start-up); the last one repeats. After a refusal (429) an ask costs no request until the next day (install-token.js).
export const RETRY_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000, 60 * 60_000];

/** migrate(), asked again until the key is there or is no longer wanted. -> the first try's answer; renewed() is called once, when a key was made (first try or later).
 * later(fn, ms): the timer, which a test replaces. */
export async function keepKey(storage, {env = process.env, fetcher = globalThis.fetch, renewed = () => {}, later = (fn, ms) => setTimeout(fn, ms).unref(), attempt = 0} = {}) {
  const result = await migrate(storage, env, fetcher);
  if (result.moved) renewed();
  else if (!result.ok && !siteOffForUser() && wanted(storage)) {   // another AI or an own key since: no further try
    later(() => keepKey(storage, {env, fetcher, renewed, later, attempt: attempt + 1}), RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
  }
  return result;
}

// Own key saved: stop using Free AI.
export function stop(storage, env = process.env) {
  if (!isOn(storage.settings())) return;
  storage.saveSettings({aiFree: false, aiTrial: false});
  apply(storage.settings(), env);
}

// The person's own Anthropic key while Free AI holds the key slot (set by start, read back by leave and lib/secrets.js). Kept under this name.
export const OWN_KEY = 'ANTHROPIC_OWN_KEY';
/** Free's token in the slot is kept under TRIAL_KEY before the slot takes another key, so a later start needs no website call. Never throws on a missing token. */
export function keepToken(storage) {
  const slot = storage.secret('ANTHROPIC_API_KEY') || '';
  if (/^JPF1\./.test(slot) && storage.secret(TRIAL_KEY) !== slot) storage.setSecret(TRIAL_KEY, slot);
}
// The person's own key, in the slot or kept aside while Free AI holds the slot: '' when they never saved one.
export const ownKey = storage => { const slot = storage.secret('ANTHROPIC_API_KEY') || ''; return isFreeKey(slot) ? storage.secret(OWN_KEY) || '' : slot; };
// Another AI chosen while Free is on with the 'api' engine (the API key card, #1017): Free IS the 'api' engine, so Free is left; the slot takes the person's own key
// back (or stays empty, waiting for one) and Free's token is kept under TRIAL_KEY, never deleted, so Undo and switching back are instant (owner, 8 Dec 2026: the
// 17 Nov case, one click deleted it and Apply said "Choose your AI first"). Not on Free: nothing to do. -> true when Free was left.
export function leave(storage, env = process.env) {
  if (!isOn(storage.settings())) return false;
  keepToken(storage);
  storage.setSecret('ANTHROPIC_API_KEY', ownKey(storage));
  storage.setSecret(OWN_KEY, '');
  stop(storage, env);
  return true;
}

// The install's own AI token (JPF1.…) for an install whose Free AI is not on (it has its own key): kept on this Mac only, as the app's proof of the install to the website
// (the trial status, the notify e-mail, ensureRepoKey below). Never sent to GitHub (3 Nov 2026). Kept under this name; never throws.
export const TRIAL_KEY = 'JOBADABRA_TRIAL_KEY';
export async function ensureTrialKey(storage, fetcher = globalThis.fetch) {
  if (storage.secret(TRIAL_KEY) || /^JPF1\./.test(storage.secret('ANTHROPIC_API_KEY') || '') || siteOffForUser()) return;
  const install = installId(storage);
  try {
    const token = await installToken(storage, install, 'ai', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher});
    if (token) storage.setSecret(TRIAL_KEY, `JPF1.${install}.${token}`);
  } catch (error) { appLog('cloud', 'repo key not kept', {error: error.message, decidedBy: 'ensureRepoKey'}); }   // offline: the next sync tries again
}

// The key an Always-on repo on GitHub holds in place of the AI key (owner, 3 Nov 2026: "Free AI key, I think it's a security and cost risk to let it be copied and mass distribute outside the Jobadabra app").
// JPT1.<handle>.<mac> from the website: an opaque handle mapped to this install, good for the trial status and the notify e-mail and for nothing that spends AI. The website mints it only
// for a caller that shows the install's own AI key, so the proof is the key already on this Mac (a Free AI one, or the one ensureTrialKey keeps for an own-key install). Kept under this name.
export const REPO_KEY = 'JOBADABRA_REPO_TRIAL_KEY';
/** Gets this install's repo key from the website once and keeps it (storage secret REPO_KEY), for payload() in lib/github.js to send in place of the AI key.
 *  Takes the storage and a fetcher (tests); needs the install's own JPF1 key as proof (TRIAL_KEY or the Anthropic slot), else asks nothing. Returns nothing and never throws: a refusal or an
 *  answer that is not a JPT1 key keeps nothing; a failure (offline, or a store that refuses the secret) is written to the app log, never swallowed (3 Nov 2026: an unknown secret name hid here). */
export async function ensureRepoKey(storage, fetcher = globalThis.fetch) {
  if (/^JPT1\./.test(storage.secret(REPO_KEY) || '') || siteOffForUser()) return;
  const proof = [storage.secret(TRIAL_KEY), storage.secret('ANTHROPIC_API_KEY')].find(key => /^JPF1\./.test(key || '')) || '';
  const install = proof.split('.')[1];
  if (!install) return;
  try {
    const key = await installToken(storage, install, 'trial', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher, proof});   // the one way to ask the site for a token (install-token.js)
    if (/^JPT1\./.test(key)) storage.setSecret(REPO_KEY, key);
  } catch (error) { appLog('cloud', 'repo key not kept', {error: error.message, decidedBy: 'ensureRepoKey'}); }   // offline: the next sync tries again
}
