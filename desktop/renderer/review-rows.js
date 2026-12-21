// Pure: the review before Send in its two groups. "Check these first" holds the questions the form check marked as able to reject the person (its `knockouts`, any language: extension/page/categories.js)
// the required ones whose answer we cannot read, and the text the AI wrote that they have not read yet (#5050: the row says "Read this first"); everything else follows, in the form's order. Why (owner, 21 Dec 2026, "Build it (Recommended)" on the pictures; 27: an answer nobody can read
// on a question that matters must be the first thing seen). Guard: test/unit/renderer/ready-review.test.js.
import {keyOf} from './question-filter.js';

const short = label => keyOf(String(label || '').slice(0, 120));   // the report cuts a label at 120 characters (lib/review.js)
/** `rows`, `saved`: lib/review-answers.js read; `knockouts`, `drafts` (asked-items.js readyDrafts): the form report's labels. -> {first: [row], rest: [row], rejects: whether `first` holds one that can reject}. */
export function reviewGroups({rows = [], saved = []} = {}, knockouts = [], drafts = []) {
  const named = labels => new Set(labels.map(short).filter(Boolean)), marked = named(knockouts), written = named(drafts);
  const all = [...rows, ...saved].map(row => ({...row, knockout: marked.has(short(row.label)), draft: written.has(short(row.label))})), matters = all.filter(row => !row.knockout && (row.draft || (row.required && !row.readable)));
  const first = [...all.filter(row => row.knockout), ...matters];
  return {first, rest: all.filter(row => !first.includes(row)), rejects: first.some(row => row.knockout)};
}
