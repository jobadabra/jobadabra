// One fact, one entry (A307, owner, 24 Dec 2026): the saved lines of Your details grouped by the fact they state, shared by the card (renderer/availability-view.js) and the choice (lib/fact-choice.js), so both see the same two answers.
// Which line states which fact is the AI's word, noted when the answer was saved (lib/fact-join.js); nothing is concluded from the words here. Pure. Guard: test/unit/main/fact-choice.test.js.
import {joinSalary, splitSalary} from './question-values.js';

/** Pure: a label or value as compared: no bold marks, one space, lower case. */
export const same = text => String(text ?? '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const valueKey = value => same(joinSalary(splitSalary(value)) || value);
// The AI said these two lines say the same thing; it holds only while both still read as they did then.
const agreed = (line, root) => Array.isArray(line.agrees) && same(line.agrees[0]) === same(root.value) && same(line.agrees[1]) === same(line.value);

/**
 * Pure: [{label, value, kind?, note?, of?, ways?, agrees?}] (lib/fact-ways.js withWays) -> one entry per fact, in the page's order:
 * {line: the fact's own line, others: the other lines that state it, ways: the other wordings forms used, answers: [{value, labels}] (more than one = the person must choose)}.
 */
export function groupFacts(lines) {
  const root = line => (line.of && lines.find(each => each !== line && !each.of && same(each.label) === same(line.of))) || line;
  return lines.filter(line => root(line) === line).map(line => {
    const others = lines.filter(each => each !== line && root(each) === line), answers = [];
    for (const each of [line, ...others].filter(one => String(one.value ?? '').trim())) {
      const found = answers.find(answer => valueKey(answer.value) === valueKey(each.value)) || (each !== line && agreed(each, line) ? answers.find(answer => answer.labels.includes(line.label)) : null);
      if (found) found.labels.push(each.label); else answers.push({value: each.value, labels: [each.label]});
    }
    return {line, others, answers, ways: [...new Set([...(line.ways || []), ...others.map(each => each.label)])]};
  });
}
