// What learning brought, in numbers, on this computer only: per form (answered from what is saved, needed the person and why, learned, asked) and the records held today.
// Why (owner, 23 Dec 2026: after a few tens of applications "we should already know how to fill almost 100% of the forms"): without a number per form nobody can see whether that happens.
// Invariants: numbers and fixed words only, never a question, an answer or an address; a form is counted once however many refills; what is not known is absent, never 0; nothing is sent from here.
// Guard: test/unit/main/learning-counts.test.js.
import {createHash} from 'node:crypto';
import {answerChainsFor, offersOf} from './answer-chain.js';
import {addressKey} from './form-address.js';
import {learningsOf} from './learnings.js';
import {log} from './log.js';
import {leftReason} from './question-labels.js';
import {cached} from './question-verdicts.js';
import {openStore} from './store/index.js';
import {keyOf} from '../renderer/question-filter.js';

const ADDED = ['learned_gained', 'learned_widened', 'learned_conflict', 'asks_added'], ONCE = ['learned_matched', 'asks_again', 'asks_source_had'];   // summed over a form's refills; the most one fill said
const MOST = 300, KEEP_DAYS = 60, DAY = 24 * 60 * 60 * 1000;
const NOT_ABOUT = new Set(['legal', 'demographic', 'written']), ABOUT = new Set(['contact', 'knockout', 'normal', 'preference', 'office_commitment']);
const CLICKED = new Set(['not_taken', 'menu_not_clicked', 'menu_not_opened', 'menu_not_selected', 'menu_not_read', 'menu_other_choice', 'not_kept_after_tries', 'real_click', 'no_option', 'unread']);
const idOf = url => createHash('sha256').update(addressKey(url)).digest('hex').slice(0, 16);

// 'about' the person, 'out' (a consent, a private trait, their own words, one job's, a file) or '' when nobody judged it. The kept verdict first, then the fill's own category.
function kindOf(field, verdict) {
  if (field.type === 'file' || (verdict && (verdict.reuse === 'consent' || verdict.reuse === 'one_job' || verdict.sensitive === true || verdict.person_only === true))) return 'out';
  const steps = [field.won, ...(field.looked || [])].filter(Boolean), category = steps.find(step => step.category)?.category;
  if (NOT_ABOUT.has(category)) return 'out';
  return verdict || ABOUT.has(category) || steps.some(step => step.result === 'found' && /^your (details|CV)/.test(step.place)) ? 'about' : '';
}
const whyOf = field => {
  if (field.offered) return 'proposed';
  const reason = leftReason(field.reason);
  return reason === 'proposed' ? 'proposed' : CLICKED.has(reason) && field.outcome !== 'filled' ? 'click_failed' : 'not_known';
};

/** Pure: a form's record (lib/answer-chain.js) -> its questions about the person, counted. `verdictOf(question)`: the kept verdict, or undefined. */
export function fieldCounts(record, verdictOf = () => undefined) {
  const counts = {fields_from_profile: 0, fields_guessed: 0, fields_needed_person: 0, fields_needed_why: {not_known: 0, proposed: 0, click_failed: 0}, fields_unjudged: 0, fields_changed: 0};
  for (const field of Object.values(record?.fields || {})) {
    const kind = kindOf(field, verdictOf(field.question));
    if (kind === 'out') continue;
    if (!kind) { counts.fields_unjudged += 1; continue; }
    if (field.corrected) counts.fields_changed += 1;
    if (field.everFilled || (field.outcome === 'filled' && field.won && !/^you\b/.test(field.won.place))) counts[field.won?.fact === 'none' ? 'fields_guessed' : 'fields_from_profile'] += 1;
    else { counts.fields_needed_person += 1; counts.fields_needed_why[whyOf(field)] += 1; }
  }
  return counts;
}

/** Notes what one fill of the job's form taught and asked: any of ADDED and ONCE; a count not known is left out. */
export function noteForm(storage, jobUrl, given, now = Date.now()) {
  if (!addressKey(jobUrl)) return;
  const kept = storage.settings().learningCounts || {}, id = idOf(jobUrl), {at: _at, ...was} = kept[id] || {}, next = {...was};
  for (const name of [...ADDED, ...ONCE]) {
    const n = given?.[name];
    if (Number.isInteger(n) && n >= 0) next[name] = ADDED.includes(name) ? (was[name] || 0) + n : Math.max(was[name] || 0, n);
  }
  const {[id]: _old, ...others} = kept;
  storage.saveSettings({learningCounts: Object.fromEntries([...Object.entries(others).filter(([, each]) => now - each.at < KEEP_DAYS * DAY), [id, {...next, at: now}]].slice(-MOST))});
}

/** One form's counts, or null when nothing is known of it: never read as 0. */
export function formCounts(storage, jobUrl) {
  const record = answerChainsFor(storage).read(jobUrl), known = cached(storage), {at: _at, ...events} = storage.settings().learningCounts?.[addressKey(jobUrl) ? idOf(jobUrl) : ''] || {};
  const filled = record && Object.keys(record.fields).length ? fieldCounts(record, question => known[keyOf(question)]) : {};
  return Object.keys(events).length || Object.keys(filled).length ? {...filled, ...events} : null;
}

/** Pure: the answers page's outline -> how many records it holds by state, and how many questions are open. */
export function heldIn(outline) {
  const all = learningsOf(outline), of = state => all.filter(each => each.answer && (each.item.state || '') === state).length;
  return {records_confirmed: of(''), records_new: of('new'), records_guess: of('guess'), records_conflict: of('conflict'), asks_open: all.filter(each => !each.answer && !each.item.optional).length};
}
/** The records held now ({records_…, asks_open}). Throws when the page cannot be read. */
export const recordsHeld = async (storage, {fetcher} = {}) => heldIn(await openStore(storage, {fetcher}).page('answers').outline());

const sum = (into, from) => { for (const [name, n] of Object.entries(from)) { if (typeof n === 'number') into[name] = (into[name] || 0) + n; else into[name] = sum(into[name] || {}, n); } return into; };
/** Once a UTC day, one log line: the last 30 days' forms summed, what became of the proposals by kind, and the records held. Never throws. */
export async function logDay(storage, {fetcher, now = Date.now()} = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (storage.settings().learningCountsDay === day) return false;
  storage.saveSettings({learningCountsDay: day});
  try {
    const jobs = answerChainsFor(storage).list().filter(each => Object.keys(each.fields).length);
    log('learning', `the last 30 days: ${jobs.length} form(s)`, {...jobs.reduce((all, each) => sum(all, formCounts(storage, each.jobUrl) || {}), {}), proposals: jobs.reduce((all, each) => sum(all, offersOf(each)), {}), ...await recordsHeld(storage, {fetcher})});
  } catch (error) { log('learning', 'the counts could not be made', {error: String(error?.message || error).slice(0, 200)}); }
  return true;
}

/** Starts the daily line: a minute after the app start, then looked at every 6 hours. Not in the demo. */
export function startDailyCounts(storage, {demo = false} = {}) {
  if (demo) return;
  setTimeout(() => logDay(storage), 60000);
  setInterval(() => logDay(storage), 6 * 3600 * 1000);
}
