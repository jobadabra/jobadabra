// Product analytics (PostHog, EU cloud) without PostHog's SDK: which steps people take and where they stop (setup, first search, kit,
// apply, applied), so the funnel and the paths can be read in PostHog. Only events from the list below, only short flags, numbers and
// scrubbed words as properties, never anything a person wrote or read in the app (no CV, jobs, companies, answers, mail). Since 13 Oct 2026 also time on a
// screen (active/idle seconds) and clicks as a named control + percent position (owner: "enable the heatmaps"), still no text. The id is the
// random install id; no person profile, no IP-based location, no screen recording, no autocapture. Follows the same
// "Technical reports" switch as everything else that leaves this computer.
import {scrub} from './telemetry.js';

export const EVENTS = ['app_start', 'page_view', 'setup_step', 'search_done', 'first_search_done', 'kit_prepared', 'apply_started', 'applied',
  'feedback_sent', 'update_installed', 'screen_time', 'ui_click',
  'ui_stuck', 'palette_empty',   // a button pressed with nothing happening or again and again, a ⌘K search that found nothing (owner, 13 Dec 2026)
  'feature_step',   // how far the person got with a feature: not ready, never saw it, saw it, used it (lib/feature-steps.js; owner, 13 Dec 2026)
  'feature_hint',   // a hint at a feature was shown, opened or answered Not now (lib/feature-hints.js; owner, 13 Dec 2026)
  'popup',   // a pop-up shown, a button in it pressed, or closed without one: names only (renderer/popup-events.js; owner, 15 Dec 2026)
  'discovery',   // a pop-up inviting the person to turn a feature on: shown, accepted or Not now, with the settings' version (lib/discovery-popups.js; owner, 15 Dec 2026)
  'flow_start', 'flow_end',   // one attempt at a key flow and how it ended (lib/flow-health.js; owner, 12 Dec 2026)
  'application_after',   // what came of a hand-over within a day: finished, left or returned (lib/application-report.js; owner, 21 Dec 2026)
  'application',   // one application: its mode, how it ended, how far it came and why it stopped (lib/application-report.js; owner, 21 Dec 2026)
  'submit_press',   // one Submit and each later result: form system or "other", browser, who pressed, result, seconds (lib/press-line.js usageOf; owner, 21 Dec 2026)
  'knockout_check', 'work_table_answer', 'knockout_answer',   // the second reading of a work-permit or other knockout answer, and what the person did with one they were asked: counts and fixed words (lib/knockout-counts.js; 21 Dec 2026)
  'check_facts',   // open questions of a form check looked up in the person's saved facts, and how many those answer: counts only (lib/check-facts-counts.js; 21 Dec 2026)
  'mail_push',   // what a push about new mail led to: checked, only advertising, failed, or missed; seconds and counts only (lib/mail-push.js; 23 Dec 2026)
  'ai_setup_state',   // ai_setup_state {family, state, os}: a readiness state of the person's own AI plan reached (lib/plan-handlers.js; owner, 2 Nov 2026: count who sits at "only the Claude app")
  'settings_snapshot', 'setting_changed',   // what this install has switched on, daily and on change (lib/settings-snapshot.js; owner, 15 Dec 2026: Feature adoption)
  'action'];   // one press of a main action from a fixed list (lib/action-events.js; owner, 15 Dec 2026: "as many analytics as possible")
export const PAGES = ['focus', 'jobs', 'sessions', 'actions', 'calendar', 'interviews', 'strategy', 'settings', 'reports'];
// What the window may report about use (renderer/usage-signals.js): seconds on a screen, split active/idle, and a click as a control's own name plus its place in the window
// (whole percents). Anything else is dropped; no label, text or content ever travels.
/** Signals of use, not steps: they stay out of the crash trail (lib/telemetry-handlers.js). */
export const USE_SIGNALS = ['screen_time', 'ui_click', 'ui_stuck', 'palette_empty', 'feature_step', 'feature_hint', 'popup', 'settings_snapshot', 'setting_changed', 'action', 'discovery'];   // action: a press, as ui_click
/** The crash trail's writer, given steps only: a press is no step. */
export const stepsOnly = note => (event, props) => { if (!USE_SIGNALS.includes(event)) note(event, props); };
const NAME = /^[a-z][a-z0-9_-]{0,29}$/;   // its own copy, not the window's (renderer/usage-signals.js CONTROL): this side checks what the window sends
const POPUP = /^[a-z][a-z0-9-]{0,39}$/, ACTION = /^[a-z][a-z0-9_-]{0,39}$/, HOW = ['shown', 'button', 'dismiss'];   // the window's own copy: renderer/popup-events.js
const whole = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
export function usageEvent(payload) {
  const {kind, page, active, idle, control, x, y, part, presses, changed, popup, how, action, secs} = payload || {};
  // A pop-up is about itself, on any page: its name, what happened, the button's name ('' for none), whole seconds open (renderer/popup-events.js).
  if (kind === 'popup') return POPUP.test(popup) && HOW.includes(how) && (action === '' || ACTION.test(action)) && whole(secs, 3600) ? {name: 'popup', props: {popup, how, action, secs}} : null;
  if (!PAGES.includes(page)) return null;
  if (kind === 'screen_time' && whole(active, 3600) && whole(idle, 3600)) return {name: 'screen_time', props: {page, active, idle}};
  if (kind === 'ui_click' && typeof control === 'string' && NAME.test(control) && whole(x, 100) && whole(y, 100)) return {name: 'ui_click', props: {page, control, x, y}};
  if (kind === 'ui_stuck' && [control, part].every(name => typeof name === 'string' && NAME.test(name)) && whole(presses, 50) && presses > 0 && typeof changed === 'boolean') return {name: 'ui_stuck', props: {page, control, part, presses, changed}};
  if (kind === 'palette_empty') return {name: 'palette_empty', props: {page}};
  return null;
}
// The start after an update: the version this copy ran last time and the one it runs now (a fixed-shape version, nothing else). The first start ever, the same
// version and a version that is not plain digits give nothing. update_installed was on the list from the start but nothing sent it (13 Oct 2026).
const VERSION = /^\d+\.\d+\.\d+(?:[-.][\w.]{1,20})?$/;
export const updateStep = (last, now) => VERSION.test(String(last)) && VERSION.test(String(now)) && last !== now ? {from: String(last), to: String(now)} : null;
const FLUSH_AT = 20, FLUSH_MS = 30_000, QUEUE_MAX = 100;

// Properties: lower-case names, and values that are a flag, a number, or a short word (a mode, a page, a step), scrubbed. At most 12, or `max`:
// the settings snapshot carries one flag per setting (lib/settings-snapshot.js FIELDS), still only flags, numbers and short words.
export const PROPS_MAX = {settings_snapshot: 80};
/** props {name: value} -> the same with only the first `max` entries, valid names and flag/number/short-word values (scrubbed); anything else is dropped, never thrown on. */
export function cleanProps(props = {}, max = 12) {
  const out = {};
  for (const [name, value] of Object.entries(props || {}).slice(0, max)) {
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(name)) continue;
    if (typeof value === 'boolean') out[name] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[name] = Math.round(value * 100) / 100;
    else if (typeof value === 'string' && /^[\w .:+-]{1,40}$/.test(value)) out[name] = scrub(value, 40);
  }
  return out;
}

export function create({key, host = 'https://eu.i.posthog.com', installId, version, platform = process.platform, os = '', enabled = () => true,
  fetcher = globalThis.fetch, now = () => Date.now(), timers = true, listed = () => {}} = {}) {
  let queue = [], timer = null, sending = false;
  const active = !!key;
  async function flush() {
    if (!active || !queue.length || sending) return false;
    sending = true;
    const batch = queue.splice(0, 50);
    // Why (21 Dec 2026, owner: "Add them"): "See what's sent" lists every usage event, recorded here, the one place they leave, so a new event can never be missing. Before the send: a quit right after still shows it.
    try { listed(batch); } catch { /* the list never stops the send */ }
    try {
      const response = await fetcher(`${host}/batch/`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({api_key: key, batch})});
      if (response && response.ok === false) throw new Error(`HTTP ${response.status}`);
      return true;
    } catch {
      queue = [...batch, ...queue].slice(0, QUEUE_MAX);   // kept for the next try, never grown without limit
      return false;
    } finally { sending = false; }
  }
  function track(event, props = {}) {
    try {
      if (!active || !enabled() || !EVENTS.includes(event)) return false;
      queue.push({event, distinct_id: installId, timestamp: new Date(now()).toISOString(),
        properties: {...cleanProps(props, PROPS_MAX[event]), app_version: version, platform, os: String(os).slice(0, 20), $lib: 'jobadabra', $process_person_profile: false, $geoip_disable: true}});
      if (queue.length > QUEUE_MAX) queue.shift();
      if (queue.length >= FLUSH_AT) void flush();
      else if (timers && !timer) { timer = setTimeout(() => { timer = null; void flush(); }, FLUSH_MS); timer.unref?.(); }
      return true;
    } catch { return false; }
  }
  return {active, track, flush, pending: () => queue.length};
}
