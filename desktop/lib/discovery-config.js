// The feature-discovery pop-ups' settings: the built-in values, and the owner's tuned ones from the aliases pack (lib/aliases.js writes FILE), checked here again
// with the site's own rules (jobadabra-web shared/discovery-config.js; owner, 15 Dec 2026: "so that we can fine tune our strategy in the future"). Not readable or
// not valid: the built-in values. Plan: jobadabra-web docs/superpowers/plans/2026-12-15-popups-discovery.md. Guard: test/unit/main/discovery-popups.test.js.

/** The features a pop-up may invite the person to turn on, most valuable first (the default order); the same list as the site's. */
export const FEATURES = ['linkedin', 'gmail', 'notifications', 'always_on', 'job_boards', 'built_in_ai'];
export const LIMITS = {dailyCap: [0, 2], useMinutes: [10, 600], againDays: [1, 90], maxAsks: [1, 5]};
/** Owner, 15 Dec 2026: one a day, after an hour of use, again 14 days after "Not now", at most twice each. */
export const DEFAULTS = Object.freeze({version: 1, order: FEATURES, off: [], dailyCap: 1, useMinutes: 60, againDays: 14, maxAsks: 2});
export const FILE = 'data/discovery-config.json';

const within = (value, [low, high]) => Number.isInteger(value) && value >= low && value <= high;
const known = list => (Array.isArray(list) ? list : []).filter((name, i, all) => FEATURES.includes(name) && all.indexOf(name) === i);

/** A config as both ends accept it, or null: known names only, each once; numbers inside LIMITS; a feature missing from `order` goes last. */
export function cleanConfig(given) {
  if (!given || typeof given !== 'object' || !Number.isInteger(given.version) || given.version < 1) return null;
  if (!Object.entries(LIMITS).every(([name, range]) => within(given[name], range))) return null;
  const order = known(given.order);
  return {version: given.version, order: [...order, ...FEATURES.filter(name => !order.includes(name))], off: known(given.off),
    dailyCap: given.dailyCap, useMinutes: given.useMinutes, againDays: given.againDays, maxAsks: given.maxAsks};
}

/** The settings in force: the pack's last good copy, else DEFAULTS. Never throws. */
export function discoveryConfig(storage) {
  try { return cleanConfig(JSON.parse(storage.readText(FILE) || 'null')) || {...DEFAULTS}; } catch { return {...DEFAULTS}; }
}
