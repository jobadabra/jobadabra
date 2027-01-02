// Which feature to hint at now, if any: one list with a condition each, read from what is on this computer, and the limits that keep it quiet.
// Why (owner, 13 Dec 2026: "How we can better help users discover our features... step by step, when they reached the needed step... but without overwhelming them"; the plan approved the same day, "Yes, as drawn"):
// docs/superpowers/plans/2026-12-13-feature-discovery.md. The window draws it (renderer/pages/feature-hints.js); who used what is lib/feature-steps.js.
// Invariants:
//   - one unasked thing a day over everything: a hint, a mini-tour, "New in this version" and the connection pop-ups (renderer/popup-slot.js) take the same day; a hint already shown today stays the day's one until it is answered or used;
//   - a hint is shown on at most MAX_SHOWN days, AGAIN_DAYS apart at least ("Not now" and not answering count the same), never once the feature was used, never on the first day of use;
//   - a condition that cannot be read is false: a wrong hint is worse than none; nothing here throws or starts anything;
//   - only the feature's fixed name and the answer leave (PostHog's feature_hint), once each per person, with Technical reports on; what a hint says about a job or an interview stays here.
// Guard: test/unit/main/feature-hints.test.js.
import {NEWS} from '../renderer/whats-new-list.js';
import {askedFacts, stillMissing} from './asked-facts.js';
import * as backup from './backup.js';
import {cloudOn} from './cloud-on.js';
import * as interviews from './interviews.js';
import * as viewCache from './view-cache.js';

const FILE = 'feature-hints.json', DAY_MS = 86400000;
export const MAX_SHOWN = 2, AGAIN_DAYS = 7, STRONG = 70, IMPORT_DAYS = 5, PANELS = 5, NEWS_MAX = 3;
const ANSWERS = ['opened', 'not-now'];
// The mini-tours (renderer/pages/mini-tours.js has their stops), each once, the first time its place opens after the first day; none when the person found the place's features alone.
const TOURS = {job: ['tailor', 'match'], sessions: [], interviews: ['record', 'prep', 'calendar'], profile: []};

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

const factsAsked = storage => askedFacts({jobs: jobsOf(storage), verdicts: storage.settings().questionVerdicts, never: storage.settings().missingFacts?.never, languages: listed(storage, 'jobs')?.languages_asked});

/**
 * The list, in the order it is tried. `at`: the place the window asks for; `when({storage, now, ctx, seen, uses, eligible})` -> what the words and the button need, or a falsy value.
 * `many`: one hint for several things (a Profile fact each), so no one use ends it; `eligible(key)` filters the candidates and `when` returns the chosen key.
 * `once`: not a feature but something to know: shown on one day only, whatever the answer, and never in the Monday report.
 * `weekly`: its moment for the Monday report, which has no open job (else `when` says it).
 * Not here on purpose: what already has its own notice at the right moment (Re-score, Ready to send, Gmail, LinkedIn, Telegram, Always on, the extension).
 */
export const HINTS = {
  prep: {at: 'interviews', when: ({storage, now}) => {
    const item = (listed(storage, 'focus')?.focus?.items || []).filter(one => one.kind === 'prepare' && one.page_id && one.prep_at && !one.prep_stale && within(one.at, now, 14)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
    return item && {company: item.company || item.job || '', item: {page_id: item.page_id, company: item.company || '', job: item.job || '', url: item.job_url || '', badge: ''}};
  }},
  review: {at: 'interviews', when: ({storage}) => { const draft = interviews.drafts(storage).find(one => one.status === 'ready'); return draft && {draft: draft.id}; }},
  record: {at: 'interviews', when: ({storage, now}) => { const job = coming(storage, now, 2)[0]; return job?.company && {company: job.company}; }},
  tailor: {at: 'job', weekly: ({storage}) => { const left = strongLeft(storage); return left.length >= 3 && left.some(one => one.code && !one.tailored); }, when: ({storage, ctx}) => {
    const job = strongLeft(storage).find(one => one.url === ctx.url), {from, to} = ctx;
    return job?.code && !job.tailored && Number.isInteger(from) && Number.isInteger(to) && to > from && strongLeft(storage).length >= 3 && {from, to};
  }},
  fact: {at: 'jobs', many: true, when: ({storage, ctx, eligible}) => { const fact = stillMissing(factsAsked(storage).filter(each => eligible(`fact ${each.id}`)), ctx.held); return fact && {key: `fact ${fact.id}`, fact: fact.id, label: fact.label, count: fact.count, url: fact.url, language: fact.language}; }},
  batch: {at: 'jobs', when: ({storage, uses}) => { const count = Math.min(uses('apply'), jobsOf(storage).filter(applied).length); return count >= 3 && strongLeft(storage).length >= 3 && {count}; }},
  match: {at: 'job', weekly: ({seen}) => seen.panels.length >= PANELS, when: ({storage, ctx, seen}) => seen.panels.length >= PANELS && !!jobsOf(storage).find(job => job.url === ctx.url && !applied(job))?.code && {}},
  import: {at: 'jobs', when: ({storage, seen}) => seen.days.length >= IMPORT_DAYS && jobsOf(storage).some(applied) && {}},
  calendar: {at: 'interviews', when: ({storage, now}) => coming(storage, now, 60).length >= 2 && {}},
  // Why (owner, 30 Dec 2026, "I approve"): the only backup was on the disk it should outlive, and only Settings said so. Not after the person chose a folder: they know where it goes. `local`: the CV and answers are not in Notion either. Never on a moved account (3 Jan 2027): its data is on our servers, not on this disk.
  backup: {at: 'focus', once: true, when: ({storage, placed, cloud}) => { const {lastBackupAt, backupFolder, store} = storage.settings(); return store !== 'server' && lastBackupAt && !backupFolder && placed(storage).safe === false && {local: store === 'sqlite', cloud: !!cloud(storage)}; }},
};

/** One app's hints. `steps` = {isUsed(name), uses(name)} (lib/feature-steps.js); `track` is PostHog's. -> {at, answer, free, take, hinted}; none throws. */
export function createFeatureHints({storage, steps, track = () => {}, now = () => Date.now(), hints = HINTS, placed = backup.placed, cloud = cloudOn, newsIds = NEWS.map(each => each.id)}) {
  const kept = quietly(() => JSON.parse(storage.readText(FILE))) || {};
  const state = {days: kept.days || [], day: kept.day || null, shown: {...kept.shown}, panels: kept.panels || [], told: {...kept.told}, toured: kept.toured || [], news: kept.news || null};
  // day: {date, by: 'popup' | 'hint' | 'tour' | 'news', feature?, key?, ids?, done?}; shown: a hint's key -> {times, day}; toured: places; news: the ids already seen, null before the first look
  const save = () => quietly(() => storage.writeText(FILE, JSON.stringify(state)));
  const today = () => dayOf(now());
  const taken = () => (state.day?.date === today() ? state.day : null);
  function tell(feature, answer, where = 'app') {
    const key = `${feature} ${answer}`;
    if (state.told[key] || quietly(() => track('feature_hint', {feature, where, answer})) === false) return;
    state.told[key] = true;
  }
  if (!state.news && quietly(() => !storage.settings().setupDone)) { state.news = [...newsIds]; save(); }   // a fresh install: nothing is new to it
  /** Notes that the app is used today (the first days only: the conditions count to IMPORT_DAYS). */
  function noteDay() { if (state.days.length < IMPORT_DAYS && !state.days.includes(today())) { state.days.push(today()); save(); } }
  const wanted = (name, place, ctx, eligible = mayShow) => hints[name].at === place && (hints[name].many || hints[name].once || !steps.isUsed(name)) && quietly(() => hints[name].when({storage, placed, cloud, now: now(), ctx, seen: state, uses: steps.uses, eligible})) || null;
  function mayShow(key) {
    const {times = 0, day = ''} = state.shown[key] || {};
    return times < (Object.hasOwn(hints, key) && hints[key].once ? 1 : MAX_SHOWN) && (!day || today() >= dayOf(new Date(`${day}T12:00:00`).getTime() + AGAIN_DAYS * DAY_MS));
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
      const words = used.by === 'hint' && !used.done && Object.hasOwn(hints, used.feature) && wanted(used.feature, place, ctx, key => key === used.key);
      return words && (words.key || used.feature) === (used.key || used.feature) ? {feature: used.feature, ...words} : null;
    }
    for (const name of Object.keys(hints)) {
      const words = wanted(name, place, ctx), key = words?.key || name;
      if (!words || !mayShow(key)) continue;
      state.shown[key] = {times: (state.shown[key]?.times || 0) + 1, day: today()};
      state.day = {date: today(), by: 'hint', feature: name, key};
      tell(name, 'shown'); save();
      return {feature: name, ...words};
    }
    return null;
  }
  function asksFact() {
    if (!storage.settings().setupDone) return false;
    noteDay();
    const used = taken();
    if (state.days.length < 2 || (used && (used.done || used.feature !== 'fact'))) return false;
    return factsAsked(storage).some(({id}) => (used ? used.key === `fact ${id}` : mayShow(`fact ${id}`)));
  }
  /** A place opened: whether its mini-tour may go now. Asking takes nothing: the person may have left meanwhile; the window says toured(place, 'shown') once it is drawn. */
  function tour(place) {
    if (!Object.hasOwn(TOURS, place) || state.toured.includes(place) || !storage.settings().setupDone) return false;
    noteDay();
    return state.days.length >= 2 && !taken() && !TOURS[place].some(name => steps.isUsed(name));
  }
  /** The window's word on a mini-tour: 'shown' (drawn: it takes the day and is never offered again), then how it ended, 'opened' (Done pressed on its last stop) or 'not-now' (skipped). */
  function toured(place, answer) {
    if (!Object.hasOwn(TOURS, place)) return;
    const known = state.toured.includes(place);
    if (answer === 'shown' && !known) { state.toured.push(place); state.day = {date: today(), by: 'tour'}; }
    else if (!known || !ANSWERS.includes(answer)) return;
    tell(`tour-${place}`, answer, 'tour'); save();
  }
  /** "New in this version" on Focus: the ids to show, [] when there is nothing new or the day is taken. */
  function news() {
    const ids = newsIds;
    if (!storage.settings().setupDone) return [];
    state.news ||= [];
    const used = taken();
    if (used) return used.by === 'news' && !used.done ? used.ids.filter(id => ids.includes(id)) : [];
    const fresh = ids.filter(id => !state.news.includes(id)).slice(0, NEWS_MAX);
    if (!fresh.length) return [];
    state.news = [...ids]; state.day = {date: today(), by: 'news', ids: fresh};   // seen once shown: it stays on Focus for today, and what did not fit is not new tomorrow
    save();
    return fresh;
  }
  /** Whether "New in this version" is on Focus today, or will be when Focus is opened: then the link to the version's page is there (renderer/pages/whats-new.js). Takes nothing. */
  function newsToday() {
    const used = taken();
    if (!storage.settings().setupDone || used) return used?.by === 'news' && !used.done;
    return newsIds.some(id => !(state.news || []).includes(id));
  }
  /** The Monday report's line, in the list's order: {name, env} with env 'record', or without a feature to name the top missing fact, 'fact:notice:4'. `held()`: Your details, read only then. */
  async function weekly(held) {
    if (!storage.settings().setupDone) return null;
    for (const [name, hint] of Object.entries(hints)) {
      if (hint.many || hint.once || steps.isUsed(name) || !mayShow(name)) continue;
      if (quietly(() => (hint.weekly || hint.when)({storage, now: now(), ctx: {}, seen: state, uses: steps.uses}))) return {name, env: name};
    }
    const open = factsAsked(storage).filter(each => mayShow(`fact ${each.id}`)), fact = open.length ? stillMissing(open, await held()) : null;
    return fact && {name: `fact ${fact.id}`, env: `fact:${fact.id}:${Math.min(fact.count, 999)}${fact.language ? `:${fact.language}` : ''}`};
  }
  return {
    weekly: held => weekly(held).catch(() => null),
    /** The report went out with it: it counts as one of the times it was shown. It takes no day and starts no pause, so [Open] lands where the hint with its button can show. */
    weeklySent(key) { state.shown[key] = {times: (state.shown[key]?.times || 0) + 1, day: state.shown[key]?.day || ''}; tell(key.split(' ')[0], 'shown', 'weekly'); save(); },
    tour: place => quietly(() => tour(place)) || false,
    toured,
    news: () => quietly(news) || [],
    newsToday: () => !!quietly(newsToday),
    newsDone() { if (taken()?.by === 'news') { state.day.done = true; save(); } },
    /** Whether the fact hint could show now: only then is it worth reading Your details. */
    asksFact: () => !!quietly(asksFact),
    at: (place, ctx) => quietly(() => at(place, ctx)) || null,
    /** The person pressed its button ('opened') or Not now: it goes for today either way. */
    answer(feature, answer) {
      if (!Object.hasOwn(hints, feature) || !Object.keys(state.shown).some(key => key === feature || key.startsWith(`${feature} `)) || !ANSWERS.includes(answer)) return;
      if (taken()?.feature === feature) state.day.done = true;
      tell(feature, answer); save();
    },
    /** Whether the day's one unasked thing is still to come, and taking it (a connection pop-up opened). */
    free: () => !taken(),
    take() { state.day = {date: today(), by: 'popup'}; save(); },
    hinted: feature => !!state.shown[feature],
  };
}
