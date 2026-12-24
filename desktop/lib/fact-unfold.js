// Brings back the answers an earlier build folded into a fact that says something else: each gets its own line again, from the history (lib/fact-history.js), so every form reads it.
// Why (A307, 24 Dec 2026): #5411 folded on the AI's word alone. Only its entries are looked at, once each: a fold checked since (lib/same-answer.js) carries `folded`, so a fact changed later never brings an old answer back.
// The person chose nothing here, so nothing is replaced: a wording that has a line keeps it. Guard: test/unit/main/answers-stay-apart.test.js.
import * as sections from './profile-sections.js';
import {history, markFolded} from './fact-history.js';
import {sameAnswer} from './same-answer.js';

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** -> how many answers got their line back. Throws when the page could not be read or written; those are tried again next time. */
export async function unfold(storage, {fetcher, save = sections.save} = {}) {
  const all = history(storage), waiting = all.filter(each => !each.folded && !same(each.fact, each.question));
  if (!waiting.length) return 0;
  const lines = (await sections.read(storage, fetcher)).availability || [], back = [];
  for (const entry of waiting) {
    const line = lines.find(each => same(each.label, entry.fact));
    // What the fact said when the answer was folded: the first value replaced after that, else what it says now.
    const then = all.slice(all.indexOf(entry) + 1).find(each => same(each.question, entry.fact) && same(each.fact, entry.fact))?.value ?? line?.value;
    const newest = waiting.findLast(each => same(each.question, entry.question)) === entry;
    if (newest && !lines.some(each => same(each.label, entry.question)) && !(line && sameAnswer({label: entry.question, value: entry.value}, {label: entry.fact, value: then}))) back.push({label: entry.question, value: entry.value});
  }
  if (back.length) {
    await save(storage, 'availability', [...lines, ...back], fetcher);
    const now = (await sections.read(storage, fetcher)).availability || [];
    if (!back.every(row => now.some(line => same(line.label, row.label) && same(line.value, row.value)))) throw new Error('the answers brought back did not save');
  }
  markFolded(storage, waiting);
  return back.length;
}
