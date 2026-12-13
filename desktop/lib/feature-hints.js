// Which feature to hint at now, if any: one list with a condition each, read from what is on this computer, and the limits that keep it quiet.
// Why (owner, 13 Dec 2026: "How we can better help users discover our features... step by step, when they reached the needed step... but without overwhelming them"; the plan approved the same day, "Yes, as drawn"):
// docs/superpowers/plans/2026-12-13-feature-discovery.md. The window draws it (renderer/pages/feature-hints.js); who used what is lib/feature-steps.js.
// Invariants:
//   - one unasked thing a day over everything: a hint and the connection pop-ups (renderer/popup-slot.js) take the same day; a hint already shown today stays the day's one until it is answered or used;
//   - a hint is shown on at most MAX_SHOWN days, AGAIN_DAYS apart at least ("Not now" and not answering count the same), never once the feature was used, never on the first day of use;
//   - a condition that cannot be read is false: a wrong hint is worse than none; nothing here throws or starts anything;
//   - only the feature's fixed name and the answer leave (PostHog's feature_hint), once each per person, with Technical reports on; what a hint says about a job or an interview stays here.
// Guard: test/unit/main/feature-hints.test.js.
import * as interviews from './interviews.js';
import * as viewCache from './view-cache.js';

const FILE = 'feature-hints.json', DAY_MS = 86400000;
export const MAX_SHOWN = 2, AGAIN_DAYS = 7, STRONG = 70, IMPORT_DAYS = 5, PANELS = 5;
const ANSWERS = ['opened', 'not-now'];

const quietly = work => { try { return work(); } catch { return undefined; } };
/** The day on this computer's own calendar, YYYY-MM-DD. */
export const dayOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const listed = (storage, name) => viewCache.recall(storage, name)?.result;
const jobsOf = storage => listed(storage, 'jobs')?.jobs || [];
const OPEN = new Set(['unreviewed', 'saved']);   // a job still to decide on
const applied = job => job.status === 'applied';
const strongLeft = storage => jobsOf(storage).filter(job => job.fit >= STRONG && !job.stale && OPEN.has(job.status));
const within = (at, now, days) => { const ms = Date.parse(at) - now; return ms > 0 && ms <= days * DAY_MS; };
const coming = (storage, now, days) => jobsOf(storage).filter(job => job.next_interview && within(job.next_interview, now, days)).sort((a, b) => Date.parse(a.next_interview) - Date.parse(b.next_interview));

/**
 * The list, in the order it is tried. `at`: the place the window asks for; `when({storage, now, ctx, seen, uses})` -> what the words and the button need, or a falsy value.
 * Not here on purpose: what already has its own notice at the right moment (Re-score, Ready to send, Gmail, LinkedIn, Telegram, Always on, the extension).
 */
export const HINTS = {
  prep: {at: 'interviews', when: ({storage, now}) => {
    const item = (listed(storage, 'focus')?.focus?.items || []).filter(one => one.kind === 'prepare' && one.page_id && one.prep_at && !one.prep_stale && within(one.at, now, 14)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
    return item && {company: item.company || item.job || '', item: {page_id: item.page_id, company: item.company || '', job: item.job || '', url: item.job_url || '', badge: ''}};
  }},
  review: {at: 'interviews', when: ({storage}) => { const draft = interviews.drafts(storage).find(one => one.status === 'ready'); return draft && {draft: draft.id}; }},
  record: {at: 'interviews', when: ({storage, now}) => { const job = coming(storage, now, 2)[0]; return job?.company && {company: job.company}; }},
  tailor: {at: 'job', when: ({storage, ctx}) => {
    const job = strongLeft(storage).find(one => one.url === ctx.url), {from, to} = ctx;
    return job?.code && !job.tailored && Number.isInteger(from) && Number.isInteger(to) && to > from && strongLeft(storage).length >= 3 && {from, to};
  }},
  batch: {at: 'jobs', when: ({storage, uses}) => { const count = Math.min(uses('apply'), jobsOf(storage).filter(applied).length); return count >= 3 && strongLeft(storage).length >= 3 && {count}; }},
  match: {at: 'job', when: ({storage, ctx, seen}) => seen.panels.length >= PANELS && !!jobsOf(storage).find(job => job.url === ctx.url && !applied(job))?.code && {}},
  import: {at: 'jobs', when: ({storage, seen}) => seen.days.length >= IMPORT_DAYS && jobsOf(storage).some(applied) && {}},
  calendar: {at: 'interviews', when: ({storage, now}) => coming(storage, now, 60).length >= 2 && {}},
};

/** One app's hints. `steps` = {isUsed(name), uses(name)} (lib/feature-steps.js); `track` is PostHog's. -> {at, answer, free, take, hinted}; none throws. */
export function createFeatureHints({storage, steps, track = () => {}, now = () => Date.now(), hints = HINTS}) {
  const kept = quietly(() => JSON.parse(storage.readText(FILE))) || {};
  const state = {days: kept.days || [], day: kept.day || null, shown: {...kept.shown}, panels: kept.panels || [], told: {...kept.told}};   // day: {date, by: 'popup' | 'hint', feature?, done?}; shown: feature -> {times, day}
  const save = () => quietly(() => storage.writeText(FILE, JSON.stringify(state)));
  const today = () => dayOf(now());
  const taken = () => (state.day?.date === today() ? state.day : null);
  function tell(feature, answer) {
    const key = `${feature} ${answer}`;
    if (state.told[key] || quietly(() => track('feature_hint', {feature, where: 'app', answer})) === false) return;
    state.told[key] = true;
  }
  /** Notes that the app is used today (the first days only: the conditions count to IMPORT_DAYS). */
  function noteDay() { if (state.days.length < IMPORT_DAYS && !state.days.includes(today())) { state.days.push(today()); save(); } }
  const wanted = (name, place, ctx) => hints[name].at === place && !steps.isUsed(name) && quietly(() => hints[name].when({storage, now: now(), ctx, seen: state, uses: steps.uses})) || null;
  function mayShow(name) {
    const {times = 0, day = ''} = state.shown[name] || {};
    return times < MAX_SHOWN && (!day || today() >= dayOf(new Date(`${day}T12:00:00`).getTime() + AGAIN_DAYS * DAY_MS));
  }
  function at(place, ctx = {}) {
    if (!storage.settings().setupDone) return null;
    noteDay();
    if (place === 'job' && ctx.url) {
      const code = jobsOf(storage).find(job => job.url === ctx.url)?.code;
      if (code && state.panels.length < PANELS && !state.panels.includes(code)) { state.panels.push(code); save(); }
    }
    if (state.days.length < 2) return null;
    const used = taken();
    if (used) {   // the day's one thing: the same hint again while it waits for an answer (the page was drawn again, another job was opened), else nothing
      const words = used.by === 'hint' && !used.done && Object.hasOwn(hints, used.feature) && wanted(used.feature, place, ctx);
      return words ? {feature: used.feature, ...words} : null;
    }
    for (const name of Object.keys(hints)) {
      const words = mayShow(name) && wanted(name, place, ctx);
      if (!words) continue;
      state.shown[name] = {times: (state.shown[name]?.times || 0) + 1, day: today()};
      state.day = {date: today(), by: 'hint', feature: name};
      tell(name, 'shown'); save();
      return {feature: name, ...words};
    }
    return null;
  }
  return {
    at: (place, ctx) => quietly(() => at(place, ctx)) || null,
    /** The person pressed its button ('opened') or Not now: it goes for today either way. */
    answer(feature, answer) {
      if (!Object.hasOwn(hints, feature) || !state.shown[feature] || !ANSWERS.includes(answer)) return;
      if (taken()?.feature === feature) state.day.done = true;
      tell(feature, answer); save();
    },
    /** Whether the day's one unasked thing is still to come, and taking it (a connection pop-up opened). */
    free: () => !taken(),
    take() { state.day = {date: today(), by: 'popup'}; save(); },
    hinted: feature => !!state.shown[feature],
  };
}
