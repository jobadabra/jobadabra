// Where a new answer belongs and which saved fact it states: one AI call reads the answer beside the lines Availability & compensation already holds, so one fact asked in five wordings stays one line.
// Why (A307, owner, 24 Dec 2026): "How long is your notice period?" was saved beside "Notice period", so a changed fact left its old copies in every other wording and forms were filled from those.
// Invariants: an answer leaves the lines a form reads only when the AI says "same" AND the code sees the same value (lib/same-answer.js); any other difference (month or year, on site or remote, a city, a minimum) keeps both.
//   The AI only points at a line it was shown (an id the code made); an answer that says something else is never merged or dropped here; no word on it = saved beside the others, as before.
// Guard: test/unit/main/fact-join.test.js.
import {anthropicApi} from './ai/anthropic-api.js';
import {CATALOG} from './fact-catalog.js';
import {sameAnswer, unitsDiffer} from './same-answer.js';

/** The one section whose answers join: a right to work has its own table, and a language is a line of its own. */
export const JOINS = 'availability';
const MAX_LINES = 40, MAX_LABEL = 300, MAX_VALUE = 300, UNANSWERED = '(not answered yet)';
const text = {type: 'string'};
const schemaFor = ({homes, clarity}) => ({type: 'object', additionalProperties: false, required: ['items'], properties: {items: {type: 'array', items: {type: 'object', additionalProperties: false,
  required: ['id', 'home', 'topic', 'meaning', 'clarity', 'same_fact', 'says'], properties: {id: text, home: {type: 'string', enum: homes}, topic: text, meaning: text, clarity: {type: 'string', enum: clarity},
    same_fact: text, says: {type: 'string', enum: ['', 'same', 'other']}}}}}});
export const JOIN_RULE = `Only the item "q" is new: answer it alone. The items marked saved are facts the applicant's details already hold; they are there to compare with.
And same_fact: the id of the saved item that states the very same fact as q, however either is worded and in whatever language ("How long is your notice period?" and "Notice period"); otherwise "".
A fact stated for one country, city, employer, currency or contract type is a fact of its own: a salary expected in Germany is not the general salary expectation, nor the one for Switzerland. A start date is not a notice period. When unsure, "".
And says: "same" when q's answer and that saved item's say the same thing in other words ("none" and "0 months"), "other" when they differ in any way or when unsure, "" when same_fact is "" or that item is not answered yet.`;

const same = value => String(value || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const isOpen = line => !String(line.value || '').trim() || /^❓/.test(String(line.value).trim());
// An empty fact takes an answer only when its label says all there is to say (Notice period). Pay never: its question holds the period, the place or the contract the amount is for, and the fact's label would drop that.
const takes = label => CATALOG.some(fact => fact.home === JOINS && fact.kind !== 'salary' && same(fact.label) === same(label));
/** Pure: what a new answer may join: the section's lines, then the facts it always holds (lib/fact-catalog.js) that nothing answers yet. -> [{id, label, open}] with the line as the AI reads it. */
export function candidates(lines) {
  const have = new Set(lines.map(line => same(line.label))), missing = CATALOG.filter(fact => fact.home === JOINS && !have.has(same(fact.label))).map(fact => ({label: fact.label, value: ''}));
  return [...lines, ...missing].slice(0, MAX_LINES).map((line, at) => ({id: `s${at + 1}`, label: line.label, value: line.value, open: isOpen(line), line: `${line.label.slice(0, MAX_LABEL)}: ${isOpen(line) ? UNANSWERED : String(line.value).slice(0, MAX_VALUE)}`}));
}

/**
 * Where `question` answered with `value` belongs. `lines`: what Availability & compensation holds now, [{label, value}]; the AI is {client, apiKey}.
 * rules: how a home is judged (lib/profile-move.js LINE_RULES), handed in so this file needs no store.
 * -> {home: a section key or '' (a standard answer), fact: the label of the saved line that states the same fact or '', says: 'same' | 'other' | 'open' (nobody answered that fact yet) | ''}. Throws when the AI could not be asked.
 */
export async function placeAnswer(question, value, lines, {client = null, apiKey = ''} = {}, rules) {
  const ai = client || anthropicApi(apiKey), saved = candidates(lines);
  const response = await ai.messages.create({model: rules.model, max_tokens: 2000, system: `${rules.instructions}\n${JOIN_RULE}`,
    messages: [{role: 'user', content: JSON.stringify([{id: 'q', line: `${question}: ${value}`}, ...saved.map(({id, line}) => ({id, line, saved: true}))])}],
    output_config: {format: {type: 'json_schema', schema: schemaFor(rules)}, effort: 'low'}}, {headers: {'x-jp-action': 'answer_home'}});
  const said = (JSON.parse(response.content?.find(block => block.type === 'text')?.text || '{}').items || []).find(item => item.id === 'q');
  // Prose never moves (3 Nov 2026), whatever home it named; 'stay' and 'unsure' are no section.
  const home = said && same(said.topic) && said.clarity !== 'prose' && rules.homes.includes(said.home) && !['stay', 'unsure'].includes(said.home) ? said.home : '';
  const mine = {label: question, value}, found = home === JOINS ? saved.find(each => each.id === said.same_fact) : null;
  const fact = found && !unitsDiffer(mine, found) && (!found.open || takes(found.label)) ? found : null;
  return {home, fact: fact?.label || '', says: !fact ? '' : fact.open ? 'open' : said.says === 'same' && sameAnswer(mine, found) ? 'same' : 'other'};
}
