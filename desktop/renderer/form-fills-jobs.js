// Form fills grouped by job, without a window (pages/form-fills.js draws it): one row per posting with its tries, newest first, and what changed in a try since the one before.
// Why (A187, owner, 22 Dec 2026: "when I enter an item, I see only some learnings.. What I would expect is to see a key map: field -> value..."; "if we have multiple tries per job. We can have some sort of a timeline/grouping").
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {hostOf, summary} from './form-fills-view.js';

const keyOfRun = run => String(run?.url || '').split(/[?#]/)[0].replace(/\/(application|apply)?\/?$/, '').toLowerCase() || String(run?.id);
const startOf = run => Date.parse(run?.fields?.started || run?.created_at || '') || 0;
/** Our own name for a source in a fill that put back what an earlier fill had typed (extension: "the earlier fill"): the try was the app reopening the form. */
const AGAIN = /^the earlier fill$/i;   // words-ok: our own source id

/** "52 s" or "1 min 27 s" from a run's own start and end (else its minutes); '' when neither says. */
export function durationOf(run) {
  const f = run?.fields || {};
  const ms = Date.parse(f.ended || '') - Date.parse(f.started || '');
  const seconds = Math.round(Number.isFinite(ms) && ms >= 0 ? ms / 1000 : Number(f.minutes) * 60);
  if (!Number.isFinite(seconds) || (!seconds && !f.minutes)) return '';
  return seconds < 60 ? t('pagesFormFills.seconds', {s: seconds}) : t('pagesFormFills.minSeconds', {m: Math.floor(seconds / 60), s: seconds % 60});
}

/** One run's table rows from `fields.data` (the store's, or read back from its Notion page): [{label, required, source, filled, value, note, low}]; [] when it has none. value null = not recorded. */
export const fieldsOf = run => (Array.isArray(run?.fields?.data?.fields) ? run.fields.data.fields : []).map(row => ({
  label: row.label || '', required: row.required === true, source: row.source || '', filled: row.outcome === 'filled', value: row.value ?? null, note: row.reason || '', low: row.confidence === 'low'}));

/** A try's rows, each with what changed since `before`: 'new' (filled now, not before), 'changed' (another value), 'still' (empty both times), ''. Without a try before, every mark is ''. */
export function changedFields(run, before = null) {
  const earlier = new Map((before ? fieldsOf(before) : []).map(row => [row.label, row]));
  return fieldsOf(run).map(row => {
    const old = earlier.get(row.label);
    const mark = !before ? '' : row.filled && !old?.filled ? 'new' : row.filled && row.value !== null && old.value !== null && row.value !== old.value ? 'changed' : !row.filled && old && !old.filled ? 'still' : '';
    return {...row, mark};
  });
}

/**
 * Runs -> [{key, url, title, company, tries: [run, newest first], last (the newest run), count}], jobs newest first. A run's title and company come from the job of the same posting
 * (`jobs`, the list the window already has), else the run's own, else the site's host: never an id.
 */
export function jobsOfRuns(runs = [], jobs = []) {
  const known = new Map((jobs || []).filter(job => job?.url).map(job => [keyOfRun(job), job]));
  const groups = new Map();
  for (const run of [...(runs || [])].sort((a, b) => startOf(b) - startOf(a))) {
    const key = keyOfRun(run);
    if (!groups.has(key)) groups.set(key, {key, url: run.url, job: known.get(key) || null, tries: []});
    groups.get(key).tries.push(run);
  }
  return [...groups.values()].map(group => {
    const own = group.tries.map(summary).find(one => one.title && one.title !== hostOf(group.url) && one.title !== t('helperTail.form'));
    return {...group, last: group.tries[0], count: group.tries.length,
      title: group.job?.title || own?.title || hostOf(group.url) || t('helperTail.form'), company: group.job?.company || own?.company || ''};
  });
}

/** {filled, all, optionalLeft} of a try's table; optionalLeft counts the empty ones only when no required one is empty. Null without a table. */
export function countsOf(run) {
  const rows = fieldsOf(run), left = rows.filter(row => !row.filled);
  return rows.length ? {filled: rows.length - left.length, all: rows.length, optionalLeft: left.some(row => row.required) ? 0 : left.length} : null;
}

/** Whether this try was the app reopening the form: a row of its table was put back from an earlier fill. False without a table. */
export const reopened = run => fieldsOf(run).some(row => AGAIN.test(row.source));

/** The list's filter over jobs: free text over title, company and site; outcome is the newest try's. */
export function filterJobs(groups, {text = '', outcome = ''} = {}) {
  const needle = text.trim().toLowerCase();
  return groups.filter(group => (!outcome || summary(group.last).outcome === outcome) && (!needle || `${group.title} ${group.company} ${hostOf(group.url)}`.toLowerCase().includes(needle)));
}
