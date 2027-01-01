// Where each required field's answer came from, by a fixed word, for the server run's count of answers no saved fact backs. It counts only: nothing is held or changed by it. Guard: app-core/test/answer-origin.test.js.
// What it cannot say: whether a quoted line really answers this question; that is read by hand, quote beside question (31 Dec 2026).
import { lineOf, savedLines } from './declared-facts.js';

const asked = (list) => list.map(({ question, answer }) => ({ question, answer }));

/** One answer's origin. `lines`: the person's saved lines; `mine`, `kit`: their own answers for this job and the drafted kit, as lines. */
function originOf(answer, { lines, mine, kit }) {
  if (answer.computed === 'work_table') return 'work_table';
  if (answer.category === 'contact' || answer.category === 'written') return answer.category;
  if (answer.category === 'consent' || answer.consent === true) return 'setting';
  if (mine.length && lineOf(answer.source, mine)) return 'person';
  if (lineOf(answer.source, lines)) return 'line';
  if (kit.length && lineOf(answer.source, kit)) return 'kit';
  if (answer.fact === 'employment_history' || answer.fact === 'job_source') return answer.fact === 'job_source' ? 'job_source' : 'history';
  if (answer.category === 'demographic') return 'demographic';
  return String(answer.source || '').trim() ? 'quote_not_found' : 'none';
}

/** -> {origins: {<field id>: word}} for the required fields that got a value, {} when there is none; words and ids only, never a value or a question. */
export function originsOf(answers, { fields, lines, mine = [], kit = null }) {
  const required = new Set(fields.filter((f) => f.required).map((f) => f.field));
  const context = { lines, mine: savedLines({ mine: asked(mine) }), kit: savedLines({ mine: asked(kit?.answers || []) }) };
  const got = answers.filter((a) => required.has(a.field) && String(a.value ?? '') !== '').map((a) => [a.field, originOf(a, context)]);
  return got.length ? { origins: Object.fromEntries(got) } : {};
}
