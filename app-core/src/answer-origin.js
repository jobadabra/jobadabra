// Where each required field's answer came from, by a fixed word, for the server run's count of answers no saved fact backs. It counts only: nothing is held or changed by it. Guard: app-core/test/answer-origin.test.js.
// What it cannot say: most questions are never asked for a saved line ("not_asked"), and a quoted line is not shown to answer its question. So the count alone decides nothing about a server Send: while any answer is "not_asked" those must be read by hand (31 Dec 2026).
import { lineOf, savedLines, sourceAsked } from './declared-facts.js';

const asked = (list) => list.map(({ question, answer }) => ({ question, answer }));
const COMPUTED = { work_table: 'work_table', notice: 'notice_date' };   // worked out by the code, never quoted: the permit table, the start date counted from the saved notice

/** One answer's origin. `field`: the form's field; `lines`: the person's saved lines; `mine`, `kit`: their own answers for this job and the drafted kit, as lines. */
function originOf(answer, field, { lines, mine, kit }) {
  if (COMPUTED[answer.computed]) return COMPUTED[answer.computed];
  const found = (list) => !!list.length && !!lineOf(answer.source, list);
  const quoted = String(answer.source || '').trim() !== '';
  if (quoted && !found(mine) && !found(lines) && !found(kit)) return 'quote_not_found';
  if (answer.category === 'contact' || answer.category === 'written') return answer.category;
  if (answer.category === 'consent' || answer.consent === true) return 'setting';
  if (found(mine)) return 'person';
  if (found(lines)) return 'line';
  if (found(kit)) return 'kit';
  if (answer.fact === 'employment_history') return 'history';
  if (answer.fact === 'job_source') return 'job_source';
  if (answer.category === 'demographic') return 'demographic';
  return sourceAsked(answer, field) ? 'none' : 'not_asked';
}

/** -> {origins: {<field id>: word}} for the required fields that got a value, {} when there is none; words and ids only, never a value or a question. */
export function originsOf(answers, { fields, lines, mine = [], kit = null }) {
  const required = new Map(fields.filter((f) => f.required).map((f) => [f.field, f]));
  const context = { lines, mine: savedLines({ mine: asked(mine) }), kit: savedLines({ mine: asked(kit?.answers || []) }) };
  const got = answers.filter((a) => required.has(a.field) && String(a.value ?? '') !== '').map((a) => [a.field, originOf(a, required.get(a.field), context)]);
  return got.length ? { origins: Object.fromEntries(got) } : {};
}
