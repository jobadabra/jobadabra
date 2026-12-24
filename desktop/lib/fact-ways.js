// The lines of a Your details section with what is known of how forms ask for them: each fact's other wordings, and which lines state a fact another line holds (A307, 24 Dec 2026).
// Read from the notes lib/answer-home.js keeps (lib/question-verdicts.js noteJoined); a note whose lines are gone says nothing. Pure. Guard: test/unit/main/fact-choice.test.js.
import {same} from '../renderer/fact-group.js';
import {keyOf} from '../renderer/question-filter.js';
import {unitsDiffer} from './same-answer.js';

/** Pure: lines [{label, value, …}] -> the same lines, a fact's with `ways` [wording], a line that states another's fact with `of` (that line's label) and `agrees` (the two values the AI called the same). */
export function withWays(lines, verdicts) {
  const lineOf = label => lines.find(line => same(line.label) === same(label));
  // A wording may have joined one that later joined another: the last of them that still has a line is the fact.
  const rootOf = question => {
    const seen = new Set();
    let at = question, root = lineOf(question) || null;
    while (verdicts[keyOf(at)]?.joined && !seen.has(keyOf(at))) { seen.add(keyOf(at)); at = verdicts[keyOf(at)].joined; if (!seen.has(keyOf(at))) root = lineOf(at) || root; }
    return root;
  };
  const out = new Map(lines.map(line => [line, {...line}]));
  for (const entry of Object.values(verdicts).filter(each => each?.joined && each.question)) {
    const root = rootOf(entry.question), own = lineOf(entry.question);
    if (!root || root === own || (own && unitsDiffer(own, root))) continue;   // monthly and yearly pay stay two facts, also when noted as one before
    out.get(root).ways = [...(out.get(root).ways || []), entry.question];
    if (own) Object.assign(out.get(own), {of: root.label, ...(entry.agrees && same(entry.joined) === same(root.label) ? {agrees: entry.agrees} : {})});
  }
  return [...out.values()];
}
