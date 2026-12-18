import '../i18n/screens-pages.js';
import '../i18n/screens.js';
import {getLocale, t} from '../i18n/index.js';
import {stopReason, stopText} from '../i18n/ai-stop-words.js';
import {STOP_REASONS} from './ai-stop.js';
// The Jobs page's own notices as items of its one attention bar (owner, 8 Dec 2026: "I want ONE notice area on Jobs, and it should be the existing attention bar"):
// jobs still marked Applying with no open session, and jobs not scored yet; plus the bar's urgency order and its two groups. Free of the DOM so the tests can check it.
// The counts are set by pages/jobs-render.js (stuck) and pages/jobs-score-call.js (unscored); pages/focus-suggestions.js draws the bar. A later notice is one more
// row here (its kind in suggestions.js LOOK and PROBLEMS, its action in NOTICE_DOES and focus-suggestions.js RUN). Guarded by test/unit/renderer/jobs-notices.test.js.

export const NOTICE_DOES = ['show_stuck', 'check_now', 'update_extension', 'open_suggestions', 'switch_ai'];

const counts = {stuck: 0, unscored: 0};
/** Set one notice's count (`stuck` | `unscored`, 0 = nothing to say); the bar is redrawn on the `jobs-notices` event only when it changed. */
export function setNoticeCount(part, count) {
  const value = Math.max(0, Number(count) || 0);
  if (counts[part] === value) return;
  counts[part] = value;
  globalThis.document?.dispatchEvent(new Event('jobs-notices'));
}

let extension = null;
/** The Chrome extension is behind and can be updated ({title, short, detail, button} from pages/extension-update.js), or null; the bar is redrawn only when it changed. */
export function setExtensionNotice(view) {
  if (JSON.stringify(extension) === JSON.stringify(view)) return;
  extension = view;
  globalThis.document?.dispatchEvent(new Event('jobs-notices'));
}

// A row of the pool's shape (question-entries.js row): no Not now, a count is not a suggestion to dismiss; it goes when the count does.
const row = (kind, fields) => ({kind, home: 'jobs', topic: 'applying', source: '', evidence: [], answers: [], ...fields});

/** The lasting line of Jobs and Focus while the AI in use is paused (settings.aiPaused, lib/ai-paused.js): one row with its reason and Switch AI; [] when it runs, or when another AI is in use. */
export function pausedEntries({settings = null, engine = ''} = {}) {
  const kept = settings?.aiPaused;
  if (!kept || kept.engine !== engine || !STOP_REASONS.includes(kept.reason)) return [];
  const title = stopText(getLocale(), 'aiPausedLine', {reason: stopReason(kept, getLocale())});
  return [row('ai-paused', {key: 'ai:paused', blocking: true, title, short: title, detail: stopText(getLocale(), 'aiPausedDetail'), actions: [{label: stopText(getLocale(), 'aiSwitch'), do: 'switch_ai'}]})];
}

/** The notices' rows for these counts (the ones set last by default): [] when there is nothing to say. */
export function noticeEntries({stuck = counts.stuck, unscored = counts.unscored, update = extension} = {}) {
  const rows = [];
  if (stuck > 0) rows.push(row('stuck', {key: 'jobs:stuck', blocking: true, title: t('pagesDynamicJobs.m231', {count: stuck}), short: t('pagesDynamicJobs.stuckShort', {count: stuck}), detail: '',
    actions: [{label: t('screenStaticMain.text47'), do: 'show_stuck'}]}));
  if (unscored > 0) rows.push(row('unscored', {key: 'jobs:unscored', blocking: false, title: t('pagesDynamicJobs.notScoredTitle', {unscored}), short: t('pagesDynamicJobs.notScoredShort', {unscored}),
    detail: t('pagesDynamicJobs.notScoredHint'), actions: [{label: t('screenStaticMain.text52'), do: 'check_now'}]}));
  if (update) rows.push(row('extension', {key: 'jobs:extension', blocking: false, title: update.title, short: update.short, detail: update.detail, actions: [{label: update.button, do: 'update_extension'}]}));
  return rows;
}

// Urgency (owner, 8 Dec 2026): "things that block applying first (stuck in Applying, cover letter missing), then things that improve results (old scores, unscored, details
// missing, search suggestions)". Kinds not named keep their own order after these, in the second group.
export const BLOCKS = ['stuck', 'letter'];
const IMPROVES = ['extension', 'rescore', 'unscored', 'details'];
const ORDER = ['ai-paused', ...BLOCKS, ...IMPROVES];   // a paused AI first: the scores and kits of every other row wait for it
const rank = entry => { const at = ORDER.indexOf(entry.kind); return at < 0 ? ORDER.length : at; };

/** The bar's entries, most urgent first (stable inside a rank). */
export const byUrgency = entries => [...(entries || [])].sort((a, b) => rank(a) - rank(b));

// The bar is only for problems, things wrong or missing (owner, 8 Dec 2026); suggestions and insights stay in Focus → Suggestions, counted here as one item.
export const PROBLEMS = new Set([...ORDER, 'questions-error']);

/** What the bar lists: the problems most urgent first, then one "N search suggestions" item for everything else, whose Review opens Focus → Suggestions. */
export function barEntries(entries) {
  const problems = byUrgency((entries || []).filter(entry => entry.problem || PROBLEMS.has(entry.kind)));   // problem: only some states of a kind wait for the person (an unconfirmed address, notify-suggestion.js)
  const others = (entries || []).length - problems.length;
  if (others > 0) problems.push(row('suggestions', {key: 'jobs:suggestions', blocking: false, count: others, title: t('helperRest.searchSuggestions', {count: others}),
    short: t('pagesDynamicJobs.suggestionsShort', {count: others}), detail: '',
    actions: [{label: t('pagesCommon.review'), do: 'open_suggestions'}]}));
  return problems;
}

/** Which group an entry belongs to: `blocks` (it stops applying) or `improves`. */
export const groupOf = entry => (BLOCKS.includes(entry.kind) ? 'blocks' : 'improves');

/** The group's heading. */
export const groupTitle = group => t(group === 'blocks' ? 'pagesDynamicJobs.blocksApplying' : 'pagesDynamicJobs.improvesResults');

// The folded bar is one row (owner, 8 Dec 2026: "Make the folded bar ONE row, the same height as the old attention bar"): a warning icon and the items' short words, most urgent
// first, cut to one line with "+N more"; then a count dot per group (its words in the tooltip; a click opens the bar at that group) and "Show all ▾" (no button of its own: owner, 8 Dec 2026).

/** The summary for the first `shown` items' short words: "8 jobs stuck in Applying · Cover letter missing · +3 more" (no "+N more" when every item is named). */
export function summaryWords(entries, shown = (entries || []).length) {
  const shorts = (entries || []).map(entry => entry.short).filter(Boolean);
  const named = shorts.slice(0, Math.max(1, shown));
  const rest = shorts.length - named.length;
  return [...named, ...(rest > 0 ? [t('pagesDynamicJobs.moreItems', {count: rest})] : [])].join(' · ');
}

/** The counters: [{group, tone, count, text, word}] for each group with items; the suggestions one counts the suggestions themselves; `word` is drawn beside the number ("blocking", QA #21), `text` is the tooltip ("2 block applying"). */
export function groupDots(entries) {
  const list = entries || [];
  const suggestions = list.find(entry => entry.kind === 'suggestions');
  return [
    {group: 'blocks', tone: 'bad', count: list.filter(entry => groupOf(entry) === 'blocks').length, key: 'dotBlocks', word: 'dotBlocksWord'},
    {group: 'improves', tone: 'warn', count: list.filter(entry => groupOf(entry) === 'improves' && entry !== suggestions).length, key: 'dotImproves', word: 'dotImprovesWord'},
    {group: 'suggestions', tone: 'info', count: suggestions?.count || 0, key: 'suggestionsShort', word: 'suggestionsWord'},
  ].filter(dot => dot.count > 0).map(({key, word, ...dot}) => ({...dot, text: t(`pagesDynamicJobs.${key}`, {count: dot.count}), word: t(`pagesDynamicJobs.${word}`, {count: dot.count})}));
}

/** The items the folded summary names (QA #21): optional suggestions are left to their own counter, unless they are all there is. */
export const namedEntries = entries => {
  const list = entries || [];
  return list.some(entry => entry.kind !== 'suggestions') ? list.filter(entry => entry.kind !== 'suggestions') : list;
};

/** A counter's visible parts (QA #21): its coloured number, then the word of what it counts, so the number never relies on colour alone. */
export const counterParts = ({tone, count, word}) => [{className: `nav-badge tone-${tone}`, text: String(count)}, ...(word ? [{className: 'attention-word', text: word}] : [])];

/** The toggle's words, in the bar's own row: "Show all ▾" folded, "Show less ▴" open. */
export const toggleWords = open => (open ? `${t('pagesStatus.showLess')} ▴` : `${t('pagesDynamicJobs.showAll')} ▾`);   // the same place in both states: the bar's own row
