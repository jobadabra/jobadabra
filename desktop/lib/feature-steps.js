// How far this person got with each feature: not ready for it yet, ready but never saw its button, saw it but never used it, or used it.
// Why (13 Dec 2026, owner: "observe/track features never used... either they're hard to find, either they're useless, either the users never reached in a state to be prepared
// (for example they never reached an interview to use record interview)"): a count of use alone cannot tell these apart. Shown by the site's App usage card "Features never used".
// Invariants:
//   - only a feature and a step from the lists here leave (PostHog's feature_step, lib/analytics.js), never which job or interview, and only while Technical reports are on;
//   - a step is sent once, when it is reached, and never goes back: an interview deleted later does not make the person "not ready" again;
//   - what was used before this existed counts, where it left a trace (lib/feature-rules.js `before`);
//   - this file imports nothing: the handlers that tell "used" import it, and the rules import those handlers' own modules;
//   - it never changes, delays or breaks the feature: every read, write and send is caught.
// Guard: test/unit/main/feature-steps.test.js.

export const STEPS = ['not-ready', 'unseen', 'unused', 'used'];
const FILE = 'feature-steps.json';

const quietly = work => { try { return work(); } catch { return undefined; } };

/** The tracker of one app. `features` is lib/feature-rules.js FEATURES. `track(name, props)` is PostHog's (lib/analytics.js) and answers false when nothing was sent. -> {seen(feature), used(feature), pressed(feature), tell()}; none ever throws. */
export function createFeatureSteps({storage, track, features, enabled = () => true}) {
  const kept = quietly(() => JSON.parse(storage.readText(FILE))) || {}, marks = {seen: {...kept.seen}, used: {...kept.used}, told: {...kept.told}};
  const save = () => quietly(() => storage.writeText(FILE, JSON.stringify(marks)));
  const asked = new Map();   // what a `once` feature answered at this start
  function usedBefore(name) {
    if (!features[name].once) return features[name].before(storage);
    if (!asked.has(name)) asked.set(name, features[name].before(storage));
    return asked.get(name);
  }
  function stepOf(name) {
    if (marks.told[name] === 'used') return 'used';
    if (marks.used[name] || usedBefore(name)) return 'used';
    if (!features[name].ready(storage, !!marks.seen[name])) return 'not-ready';
    return marks.seen[name] ? 'unused' : 'unseen';
  }
  function tell() {
    if (!quietly(enabled) || !quietly(() => storage.settings().setupDone)) return;   // before setup ends nobody can use any of them
    let news = false;
    for (const name of Object.keys(features)) {
      const step = quietly(() => stepOf(name));
      if (!step || STEPS.indexOf(step) <= STEPS.indexOf(marks.told[name])) continue;
      if (quietly(() => track('feature_step', {feature: name, step})) === false) continue;   // not sent: told at the next look
      marks.told[name] = step; news = true;
    }
    if (news) save();
  }
  const mark = (what, name) => {
    if (!Object.hasOwn(features, name) || marks[what][name]) return;
    marks[what][name] = true; save(); tell();
  };
  return {
    tell, used: name => mark('used', name), seen: name => mark('seen', name),
    pressed: name => { if (Object.hasOwn(features, name) && features[name].press) mark('used', name); },
  };
}

// The one tracker of this app (started by lib/telemetry-handlers.js once reporting is on); without it every call is a no-op, as in demo mode and in tests.
let tracker = null;
/** Starts this app's tracker with createFeatureSteps' deps; null stops it, and so does an app with no PostHog (no `track`). */
export const startFeatureSteps = deps => { tracker = deps?.track ? quietly(() => createFeatureSteps(deps)) || null : null; };
/** Looks again at who is ready and tells the steps reached since the last look; asked a minute after the start and every 10 minutes. */
export const tellFeatureSteps = () => tracker?.tell();
/** The person used this feature just now (called by its handler once it began). Never throws; an unknown name does nothing. */
export const featureUsed = name => tracker?.used(name);
/** What the window saw of a feature (renderer/feature-signals.js): {kind: 'feature', feature, act: 'seen' | 'pressed'}. Anything else is dropped. */
export function featureSignal({kind, feature, act} = {}) {
  if (kind !== 'feature' || typeof feature !== 'string') return;
  if (act === 'seen') tracker?.seen(feature);
  if (act === 'pressed') tracker?.pressed(feature);
}
