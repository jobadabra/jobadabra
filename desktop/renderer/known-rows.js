// Profile → About you, the pure part: which topic a saved line belongs to, what each filter shows, and how the numbers read. No DOM.
// Topics follow where a line is stored (a Your details section, a heading of the answers page), never its words. Guarded by test/unit/renderer/known-rows.test.js.

export const VIEWS = ['all', 'check', 'guess', 'confirmed'];
export const SHOWN = 3;   // rows of a topic before "Show all"
// The answers page's standard headings (lib/strategy-rebuild.js SECTION_NAMES) that say the same as a topic; every other heading is one topic, Other answers (owner, 23 Dec 2026); the page keeps its headings.
const HEADINGS = {Eligibility: 'work', 'Availability and pay': 'pay', Links: 'contact'};
export const HOMES = {eligibility: 'work', availability: 'pay', declarations: 'how', languages: 'languages'};
/** The topic an answers page heading belongs to: a fixed topic's key, else 'other'. */
export const topicOfHeading = title => HEADINGS[title] || 'other';

/** row: {label, value, state: 'confirmed' | 'check' | 'guess' | 'empty'}. An empty line shows under All only: it is neither known nor waiting for a check. */
export function visible(rows, {view = 'all', query = ''} = {}) {
  const words = query.trim().toLowerCase();
  return rows.filter(row => (view === 'all' || row.state === view) && (!words || [row.label, row.value].some(part => String(part || '').toLowerCase().includes(words))));
}
const RANK = {check: 0, guess: 1, confirmed: 1, empty: 2};
/** A topic's lines in a new list: what waits for a check first, then what is known, the empty ones last; else as stored. */
export const ordered = rows => [...rows].sort((a, b) => RANK[a.state] - RANK[b.state]);
/** How many lines each view holds ({all, check, guess, confirmed}). Each line is counted once, by its state, so All is the sum of the other three (owner, 23 Dec 2026); an empty line is in none of them. */
export function countsOf(rows) {
  const counts = Object.fromEntries(VIEWS.slice(1).map(view => [view, rows.filter(row => row.state === view).length]));
  return {all: Object.values(counts).reduce((sum, count) => sum + count, 0), ...counts};
}

export const MOST = 3;   // questions answered on the card above the list
const UNSAVED = new Set(['open', 'missing', 'contact']);   // lib/details-review.js: kinds with nothing saved yet
/** The drawers' lists -> the questions with neither a saved nor a suggested answer, in their own order (a question that stopped a fill, then the most asked). */
export const askable = ({details = [], learned = []}) => [...(learned || []), ...(details || [])].filter(q => !q.proposal && !q.value && (!q.details || UNSAVED.has(q.details.kind)));

/** {known, guessed, left} -> whole percents: `answered` is what they told us; it never says 100 while something was not, nor 0 while something was. */
export function percents({known = 0, guessed = 0, left = 0} = {}) {
  const total = known + guessed + left, of = n => (n / total) * 100;
  if (!total) return null;
  const answered = Math.round(of(known));   // our guesses are shown apart, never inside "we can answer" (the drawing the owner approved)
  return {total, known: of(known), guessed: of(guessed), answered: known < total && answered === 100 ? 99 : known && !answered ? 1 : answered};
}
