import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import '../i18n/focus-cards.js';
import {copyField} from '../i18n/display-copy.js';
// Focus's Suggestions, the Jobs bar and a home's rows: which entries each place shows and the words around them, free of the DOM so the tests
// can check them. Entries come from the engine's pool (src/suggestions.py); pages/focus-suggestions.js draws them and runs their buttons.
// Spec: docs/superpowers/specs/2026-10-28-insights-with-actions-design.md (PR 1a). Guarded by test/unit/renderer/suggestions.test.js.


export const SHOWN = 3;                              // Focus shows the 3 first, then "Show all N" (spec)
export const JOBS_TOPICS = ['search', 'applying'];   // the Jobs bar's (spec: "only the search- and applying-related ones")
// Every actions[].do the engine writes (src/suggestions.py, src/suggestions_search.py), each run by pages/focus-suggestions.js RUN.
export const DOES = ['open_insight', 'open_rejection', 'read_week', 'analyze', 'tune', 'find_jobs', 'tailor', 'prep', 'change_search', 'read_site', 'see_all', 'show_jobs', 'edit_minimum'];   // the Jobs drawers' rows write theirs in the window: question-entries.js QUESTION_DOES
// Each producer's row: its icon, its edge colour and its badge.
export const LOOK = {insight: {icon: 'bulb', tone: 'warn', badge: 'Insight'}, funnel: {icon: 'chart', tone: 'info', badge: 'Funnel'}, rejection: {icon: 'alert', tone: 'warn', badge: 'Rejection'},
  hosted: {icon: 'cloud', tone: 'info', badge: 'Always on'},
  notify: {icon: 'bell', tone: 'info', badge: 'Notifications'},   // "Get a message when something needs you" (renderer/notify-suggestion.js): always there while no channel works
  gmail: {icon: 'mail', tone: 'info', badge: 'Gmail'},   // Gmail offered at the right moment (renderer/gmail-offer-words.js): always there while it is not connected
  linkedin: {icon: 'linkedin', tone: 'info', badge: 'New'},   // LinkedIn jobs (renderer/linkedin-words.js): the switch is off
  week: {icon: 'chart', tone: 'good', badge: 'Your week'}, analyze: {icon: 'chart', tone: 'info', badge: 'Analyze'}, tune: {icon: 'sliders', tone: 'info', badge: 'Tune'},
  // Strategy's search rows (PR 1b): the icons of their Strategy rows
  places: {icon: 'pin', tone: 'info', badge: 'Places'}, ideas: {icon: 'briefcase', tone: 'info', badge: 'Roles'}, coverage: {icon: 'search', tone: 'info', badge: 'Role words'},
  filters: {icon: 'sliders', tone: 'info', badge: 'Filters'}, visits: {icon: 'external', tone: 'warn', badge: 'Sites'},
  pay: {icon: 'coins', tone: 'info', badge: 'Pay'},   // Insights PR 3 (#15): matches held under High fit by their pay
  // The Jobs drawers' rows (PR 1c): the colours of the cards they replace (cover letter and Fill your details amber, What we learned blue)
  letter: {icon: 'file', tone: 'bad', badge: 'High priority'}, details: {icon: 'user', tone: 'warn', badge: 'Details'}, learned: {icon: 'bulb', tone: 'info', badge: 'Learned'}, 'desktop-ai': {icon: 'sparkle', tone: 'info', badge: 'Your AI app'},
  'questions-error': {icon: 'alert', tone: 'bad', badge: 'Not loaded'},
  rescore: {icon: 'refresh', tone: 'warn', badge: 'Old scores'},   // the Jobs list's scores from the previous search settings (renderer/rescore-entry.js; was the yellow bar above the list)
  // The Jobs page's own notices (renderer/jobs-notices.js; owner, 8 Dec 2026: one notice area on Jobs): were the banner and the callout above the list
  'ai-paused': {icon: 'alert', tone: 'warn', badge: ''}, stuck: {icon: 'alert', tone: 'bad', badge: ''}, unscored: {icon: 'sparkle', tone: 'warn', badge: ''}, suggestions: {icon: 'bulb', tone: 'info', badge: ''}, extension: {icon: 'puzzle', tone: 'warn', badge: ''},   // the bar shows no badge
  skills: {icon: 'file', tone: 'info', badge: 'Your CV'}};   // Insights PR 2 (#6): skills only the Experience bank has

// Translate known app-owned badge/source names only; unknown source text stays original.
const BADGE_KEYS = {
  "Insight": "helperTail.insight",
  "Rejection": "helperTail.rejection",
  "Always on": "helperMore.alwaysOn",
  "Notifications": "helperTail.notifications",
  "New": "helperFlow.new",
  "Your week": "helperTail.yourWeek",
  "Analyze": "helperTail.analyze",
  "Tune": "helperTail.tune",
  "Places": "helperTail.places",
  "Roles": "helperTail.roles",
  "Role words": "helperTail.roleWords",
  "Filters": "helperTail.filters",
  "Sites": "helperTail.sites",
  "Pay": "helperTail.pay",
  "High priority": "helperTail.highPriority",
  "Details": "helperTail.details",
  "Learned": "helperTail.learnedShort",
  "Your AI app": "helperTail.yourAiApp",
  "Not loaded": "helperTail.notLoaded",
  "Old scores": "helperTail.oldScores",
  "Your CV": "helperTail.yourCv",
  "Applying": "helpers.stageApplying"
};
const badgeText = value => BADGE_KEYS[value] ? t(BADGE_KEYS[value]) : value;

// The one severity of an entry, from its LOOK tone: red = bad, yellow = warn, blue = info (good reads as info). No caller picks a colour; the row's edge and its badge follow
// this one table. Focus's drawer rows are sorted by it (pages/focus-suggestions.js rowsNow); the Jobs bar by urgency instead (renderer/jobs-notices.js; owner, 8 Dec 2026).
export const SEVERITY = [{key: 'bad', label: 'urgent'}, {key: 'warn', label: 'warning'}, {key: 'info', label: 'info'}];
/** An entry's severity key (bad | warn | info) from its kind's LOOK tone; an unknown kind or a good tone is info, never a guess of red. */
export const severityOf = entry => { const tone = (LOOK[entry.kind] || {}).tone; return tone === 'bad' || tone === 'warn' ? tone : 'info'; };
/** The entries with the most severe first (stable inside a severity). */
export const bySeverity = entries => [...entries].sort((a, b) => SEVERITY.findIndex(s => s.key === severityOf(a)) - SEVERITY.findIndex(s => s.key === severityOf(b)));

/** Up next: the Focus items that can't wait (src/suggestions.place; null = left out). An item read before places existed (a saved Focus) stays there. */
export const upNext = items => (items || []).filter(item => ('place' in item ? item.place : 'up_next') === 'up_next');

/** The Focus items that moved to Suggestions, in Focus's order (they keep their own buttons). */
export const movedItems = items => (items || []).filter(item => item.place === 'suggestions');

const stillFirst = (items, first) => movedItems(items).filter(item => (item.kind === 'still') === first).map(item => ({item}));   // "Still interested?": a person who wrote is asked about before any tip
/** Focus's Suggestions list: the old messages ("Still interested?"), the pool's entries as the engine sorted them (today's insight first), then the other moved items. -> [{entry} | {item}] */
export const focusRows = (entries, items) => [...stillFirst(items, true), ...(entries || []).map(entry => ({entry})), ...stillFirst(items, false)];

/**
 * The Jobs bar's entries: the search- and applying-related ones, Always on's card (alsoJobs, 2 Nov 2026) and today's insight whatever its topic.
 * Why (6 Nov 2026, owner: "they should be on Focus/Jobs under suggestions card"): an insight about Skills or the CV (topic 'profile') showed on Focus only.
 */
export const jobsEntries = entries => (entries || []).filter(entry => entry.alsoJobs || entry.kind === 'insight' || JOBS_TOPICS.includes(entry.topic));

/**
 * What the Jobs bar shows, from its four states (the one owner of that decision): kept paint = the top item last drawn, until Focus is read; Focus unavailable = hidden
 * (gated or failed, nothing to fill it); Focus read = its entries, hidden at zero. `rows` says whether the list may be redrawn (only once Focus is read); `top` is the most urgent
 * item's headline (what a kept paint shows), `rest` how many more there are; a kept paint also gives the folded row's `shorts` and `dots` as last drawn. Entries come sorted (renderer/jobs-notices.js byUrgency).
 * Why (#2382, owner 28 Oct 2026: "I clicked on it. It vanished"): the toggle used to redraw from entries that were empty until Focus was read, so the kept bar was hidden.
 */
export function barView({focusRead, unavailable = false, kept = null, entries = []}) {
  if (!focusRead) return {shown: Boolean(kept?.shown && kept?.top) && !unavailable, rows: false, top: kept?.top || '', rest: Math.max(0, (Number(kept?.count) || 0) - 1), shorts: kept?.shorts || [kept?.top].filter(Boolean), dots: kept?.dots || []};
  return {shown: entries.length > 0, rows: true, top: entries[0] ? copyField(entries[0], 'title') : '', rest: Math.max(0, entries.length - 1)};
}

/** A home screen's own entries (Strategy's Tune row). */
export const homeEntries = (entries, home) => (entries || []).filter(entry => entry.home === home);

/** The Focus head's count: "3 of 5" while folded, else the total. */
export const countWords = (shown, total) => (shown < total ? t('helpers.position', {index: shown, total}) : String(total));

/** A row's parts: its look, its meta line (where it comes from unless the badge says it, what it says), and the evidence behind it for the hover. */
export function entryParts(entry) {
  const look = LOOK[entry.kind] || {icon: 'bulb', tone: 'info', badge: ''};
  const badge = badgeText(look.badge), translatedSource = badgeText(copyField(entry, 'source'));
  const source = translatedSource === badge ? '' : translatedSource;
  return {...look, badge, headline: copyField(entry, 'title'), meta: [source, copyField(entry, 'detail')].filter(Boolean), evidence: (copyField(entry, 'evidence') || []).join('\n')};
}
