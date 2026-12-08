// The extension's fill switches, kept in the app (Settings → Apply → Filling; owner, 8 Dec 2026: "Majority of the settings should be desktop app-based not extension based").
// The extension asks POST /extension/fill-settings on every fill (extension/fill-settings.js) and hands its old Chrome copies over once. Guard: test/unit/main/fill-settings.test.js.

/** The four switches, in the app's settings.json beside the other top-level keys. Defaults: eligibility, drop-downs and consents on; test mode off. */
export const FILL_KEYS = Object.freeze(['checkEligibility', 'clickDropdowns', 'acceptConsents', 'testMode']);

/** settings -> the four values the extension fills with. Test mode is a dev build's only (owner, 8 Dec 2026): an installed build answers false whatever is saved. */
export function fillSettingsOf(settings, {dev = false} = {}) {
  return {checkEligibility: settings?.checkEligibility !== false, clickDropdowns: settings?.clickDropdowns !== false,
    acceptConsents: settings?.acceptConsents !== false, testMode: dev && settings?.testMode === true};
}

/**
 * Keeps the extension's old Chrome values once, only for a switch the app has no value for yet, so nobody's setting flips when the page moves. Returns the keys kept.
 * A non-boolean value, an unknown key or a key the app already holds is ignored.
 */
export function carryFillSettings(storage, carry) {
  const saved = storage.settings(), patch = {};
  for (const key of FILL_KEYS) if (typeof carry?.[key] === 'boolean' && !(key in saved)) patch[key] = carry[key];
  if (Object.keys(patch).length) storage.saveSettings(patch);
  return Object.keys(patch);
}

/** The route's answer: {ok, checkEligibility, clickDropdowns, acceptConsents, testMode}; a payload's `carry` is kept first (never in demo mode, which writes nothing). */
export function fillSettingsRoute(storage, {dev = false, demo = false} = {}) {
  return payload => {
    if (!demo && payload?.carry && typeof payload.carry === 'object') carryFillSettings(storage, payload.carry);
    return {ok: true, ...fillSettingsOf(demo ? {} : storage.settings(), {dev})};
  };
}

/** Registers POST /extension/fill-settings (token-checked like every visit route: lib/server-routes.js handleVisit). */
export function registerFillSettings({DEMO, server, storage, packaged}) {
  server.setVisitRoute('/extension/fill-settings', fillSettingsRoute(storage, {dev: !packaged, demo: !!DEMO}));
}
