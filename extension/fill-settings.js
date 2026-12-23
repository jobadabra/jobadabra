// The fill switches come from the app (Settings → Apply → Filling; owner, 8 Dec 2026: "Majority of the settings should be desktop app-based not extension based"), asked on each fill
// through the app connection (POST /extension/fill-settings, desktop/lib/fill-settings.js), with saved Chrome values as the fallback until the app can take them. Guard: desktop/test/unit/extension/fill-settings-from-app.test.js.

/** The values a fill uses when the app gives none (closed, older, or your own Worker): the same defaults the app has. */
export const FILL_DEFAULTS = Object.freeze({checkEligibility: true, clickDropdowns: true, acceptConsents: true, testMode: false});
/** The keys the old options page kept in chrome.storage.local: handed to the app once, then removed. */
export const OLD_KEYS = Object.freeze(Object.keys(FILL_DEFAULTS));

/** The app's answer -> the four values; anything missing is its default (test mode only when the app says true). */
export const fillValues = answer => ({checkEligibility: answer?.checkEligibility !== false, clickDropdowns: answer?.clickDropdowns !== false,
  acceptConsents: answer?.acceptConsents !== false, testMode: answer?.testMode === true});

/**
 * Use the app's values when it answers. Otherwise use the saved Chrome values, or null when it has none.
 * The old values stay in Chrome until the app accepts the handoff. storage: chrome.storage.local; ask(path, init): the app call. Never throws.
 */
export async function readFillSettings({storage, ask}) {
  const old = await Promise.resolve().then(() => storage.get([...OLD_KEYS])).catch(() => ({}));
  const carry = Object.fromEntries(OLD_KEYS.filter(key => typeof old?.[key] === 'boolean').map(key => [key, old[key]]));
  const carrying = Object.keys(carry).length > 0;
  const answer = await Promise.resolve().then(() => ask('/extension/fill-settings', {method: 'POST', body: JSON.stringify(carrying ? {carry} : {})})).catch(() => null);
  if (!answer?.ok) return carrying ? carry : null;
  if (carrying) await Promise.resolve().then(() => storage.remove([...OLD_KEYS])).catch(() => {});
  return fillValues(answer);
}

/** Layer saved fill values over the caller's configuration and the defaults. */
export const withValues = (config, values) => ({...FILL_DEFAULTS, ...config, ...values});

/** Needs the app's own yes: a missing value means the person decides (23 Dec 2026: the setting accepts agreements such as arbitration too). Preserve an opt-out from either response. A form resumed or reopened keeps the standing setting (owner, 22 Dec 2026: "Yes, reopened too"); a box the person changed by hand stays theirs (page/fill-theirs.js). */
export const mayAcceptConsents = (config, me) => config.acceptConsents !== false && me?.acceptConsents === true;

// With "Accept consents" off a consent is not asked about, but a two-option one still needs the reading of which option agrees, for the drawer's one checkbox (A163; owner, 22 Dec 2026: "I should see
// a checkbox to tick"). Such a field is asked for its reading only: the reply's value is taken out at once (readingOnly), so nothing on the page can ever press it.
/** An open-questions list -> the Set of its field ids asked for their reading only (flow.js openQuestions fills it, askAnswers reads it). */
export const readingsAsked = new WeakMap();
/** field: one row of the form read ({type, options}). -> whether it is a radio question of exactly two options, the only consent asked about with the setting off. */
export const twoWay = field => field.type === 'radio' && field.options?.length === 2;
/** reply: the app's answer reply; fields: the Set of field ids asked for their reading only (readingsAsked), or nothing. -> the reply with those values removed, the agreeing option kept as `agrees`; a reply without answers, or no set, comes back as it is. */
export const readingOnly = (reply, fields) => (!fields || !reply?.answers ? reply : {...reply, answers: reply.answers.map(answer => (fields.has(answer.field)
  ? {...answer, value: '', ...(answer.consent === true && answer.value ? {agrees: answer.value} : {})} : answer))});
