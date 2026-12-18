// The fill switches come from the app (Settings → Apply → Filling; owner, 8 Dec 2026: "Majority of the settings should be desktop app-based not extension based"), asked on each fill
// through the app connection (POST /extension/fill-settings, desktop/lib/fill-settings.js), never read from chrome.storage. Guard: desktop/test/unit/extension/fill-settings-from-app.test.js.

/** The values a fill uses when the app gives none (closed, older, or your own Worker): the same defaults the app has. */
export const FILL_DEFAULTS = Object.freeze({checkEligibility: true, clickDropdowns: true, acceptConsents: true, testMode: false});
/** The keys the old options page kept in chrome.storage.local: handed to the app once, then removed. */
export const OLD_KEYS = Object.freeze(Object.keys(FILL_DEFAULTS));

/** The app's answer -> the four values; anything missing is its default (test mode only when the app says true). */
export const fillValues = answer => ({checkEligibility: answer?.checkEligibility !== false, clickDropdowns: answer?.clickDropdowns !== false,
  acceptConsents: answer?.acceptConsents !== false, testMode: answer?.testMode === true});

/**
 * The four values from the app, or null when it gave none (closed, an older app, your own Worker). A person's old Chrome values ride along once (the app keeps only a switch it has
 * no value for yet) and are removed when the app answered, so a setting never flips when it moves. storage: chrome.storage.local; ask(path, init): the app call (flow.js api). Never throws.
 */
export async function readFillSettings({storage, ask}) {
  const old = await Promise.resolve().then(() => storage.get([...OLD_KEYS])).catch(() => ({}));
  const carry = Object.fromEntries(OLD_KEYS.filter(key => typeof old?.[key] === 'boolean').map(key => [key, old[key]]));
  const carrying = Object.keys(carry).length > 0;
  const answer = await Promise.resolve().then(() => ask('/extension/fill-settings', {method: 'POST', body: JSON.stringify(carrying ? {carry} : {})})).catch(() => null);
  if (!answer?.ok) return null;
  if (carrying) await Promise.resolve().then(() => storage.remove([...OLD_KEYS])).catch(() => {});
  return fillValues(answer);
}

/** config + the app's values; with no answer, the defaults under what the caller passed (a test's or a harness's fixed config; settings() itself carries none of the four). */
export const withValues = (config, fromApp) => (fromApp ? {...config, ...fromApp} : {...FILL_DEFAULTS, ...config});

/** Evaluate the normal consent setting. An application resumed after an update always leaves consent to the person. */
export const mayAcceptConsents = (config, me) => config.resumed !== true && (me?.acceptConsents ?? config.acceptConsents) !== false;
