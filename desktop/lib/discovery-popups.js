// Which feature a pop-up invites the person to turn on today, if any (owner, 15 Dec 2026: "every day we should popup to enable one more feature", "Or after every 1-2h of use";
// asked in session sc: "Extend the one system (Recommended)"). The settings come from discovery-config.js (the owner tunes them on jobadabra-web /admin/growth/pop-ups).
// Invariants:
//   - the day is the one of lib/feature-hints.js and renderer/popup-slot.js: the first discovery pop-up needs that day free and takes it; a second (dailyCap 2) only follows one of ours;
//   - only after `useMinutes` of active use on this computer's day (the window's screen_time seconds, counted here and nowhere else);
//   - a feature is asked at most `maxAsks` times, `againDays` apart; off in the settings or already on (the window's `offered`) is never asked;
//   - only the feature's fixed name, the answer and the settings' version leave (PostHog `discovery`), with Technical reports on; nothing throws.
// Guard: test/unit/main/discovery-popups.test.js.
import {FEATURES, discoveryConfig} from './discovery-config.js';
import {dayOf} from './feature-hints.js';

const FILE = 'discovery.json', DAY_MS = 86400000;
export const ANSWERS = ['accepted', 'not_now'];
const quietly = work => { try { return work(); } catch { return undefined; } };

/** deps: {storage, day: {free(), take()} (feature-hints), track(name, props), config(), now()}. -> {used(secs), due(), next(isOffered), shown(feature), answer(feature, answer)}. */
export function createDiscovery({storage, day, track = () => {}, config = () => discoveryConfig(storage), now = () => Date.now()}) {
  const kept = quietly(() => JSON.parse(storage.readText(FILE))) || {};
  const state = {use: kept.use || {day: '', secs: 0}, asks: {...kept.asks}, today: kept.today || {day: '', count: 0}};
  const save = () => quietly(() => storage.writeText(FILE, JSON.stringify(state)));
  const today = () => dayOf(now());
  const countToday = () => (state.today.day === today() ? state.today.count : 0);
  const askable = (feature, cfg) => {
    const {times = 0, last = ''} = state.asks[feature] || {};
    return times < cfg.maxAsks && (!last || today() >= dayOf(new Date(`${last}T12:00:00`).getTime() + cfg.againDays * DAY_MS));
  };
  /** Whether a pop-up could go now, before any feature is looked at: setup done, under the day's cap, the hour of use reached, the day not taken by another unasked thing. */
  async function due() {
    if (!quietly(() => storage.settings().setupDone)) return false;
    const cfg = config(), count = countToday();
    if (count >= cfg.dailyCap || state.use.day !== today() || state.use.secs < cfg.useMinutes * 60) return false;
    return count > 0 || (await Promise.resolve(quietly(() => day.free())).catch(() => false)) === true;   // the first of the day needs the day free
  }
  return {
    /** Active seconds the window reported (a screen's screen_time); a new day starts again from 0. */
    used(secs) {
      if (!Number.isInteger(secs) || secs <= 0) return;
      if (state.use.day !== today()) state.use = {day: today(), secs: 0};
      state.use.secs = Math.min(state.use.secs + secs, DAY_MS / 1000);
      save();
    },
    /** The feature to ask about now: {feature, cfg} or null. `isOffered(feature)`: is it off and can it be turned on (the window's own conditions). */
    due,
    async next(isOffered) {
      if (!await due()) return null;
      const cfg = config();
      for (const feature of cfg.order) {
        if (cfg.off.includes(feature) || !askable(feature, cfg)) continue;
        if (await Promise.resolve(isOffered(feature)).catch(() => false)) return {feature, cfg: cfg.version};
      }
      return null;
    },
    /** The window drew it: one ask spent, the day taken. */
    shown(feature) {
      if (!FEATURES.includes(feature)) return;
      const cfg = config();
      state.asks[feature] = {times: (state.asks[feature]?.times || 0) + 1, last: today()};
      if (countToday() === 0) quietly(() => day.take());
      state.today = {day: today(), count: countToday() + 1};
      save();
      quietly(() => track('discovery', {feature, answer: 'shown', cfg: cfg.version}));
    },
    /** The person pressed its button (accepted) or Not now; closing it any other way is a Not now too. */
    answer(feature, answer) {
      if (FEATURES.includes(feature) && ANSWERS.includes(answer)) quietly(() => track('discovery', {feature, answer, cfg: config().version}));
    },
  };
}
