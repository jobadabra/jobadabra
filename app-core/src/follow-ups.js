// A follow-up question ("If yes to the previous question, ...") is answered for the answer the question above it really got.
// The AI reads which question a follow-up depends on and which answer to it its own answer assumes; the code only compares that with the final answer of the form, also one the code gave after the AI
// (the work-permit table, a check that took an answer back). They differ -> the follow-up is the person's, no value and no suggestion. The one above is open or only suggested -> the follow-up is only suggested.
// Why (A300, 24 Dec 2026, seen live): "what is the basis of your current work authorization" was suggested "N/A", the form's word for "no", under a sponsorship question answered "Yes".
// Invariants: no word of a question or an answer is judged here, only equality with what the AI named; a follow-up nobody named stays as it was. Used by extension.js answerForm. Guard: app-core/test/follow-ups.test.js.
import { held } from './declared-facts.js';

/** The answer call's follow_ups (extension.js ANSWER_SCHEMA): one per question a follow-up depends on. */
export const FOLLOWS_SCHEMA = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'on', 'assumed'],
  properties: { field: { type: 'string' }, on: { type: 'string' }, assumed: { type: 'string' } } } };
export const FOLLOWS_RULE = `A field may carry a "hint": the form's own help text under its box, which says how to answer it; read it with the question.
follow_ups: list every field you answer whose question depends on the answer to another question of this form ("If yes, ...", "If so, ...", "please explain your answer above", in any language), one entry for each question it depends on; "the previous questions", "the above" or "either" means every question right above it on the same subject, so one entry for each of those, never only the one your answer fits: field = the follow-up's id, on = that other question's id, assumed = the answer to that other question which your answer to the follow-up is written for, exactly as one of its options (or "Yes" / "No" for a question with none). Answer a follow-up only for the answer the other question gets. [] when the form has none.`;

const plain = (text) => String(text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * `answers` with every follow-up that does not fit the answer above it left to the person. `follows`: the call's follow_ups; `filled`: the questions the form already answers (filled-fields.js filledOf).
 * One left open takes the follow-ups that rest on it along. -> {answers, said: ['<field>:other_answer' | '<field>:open']} (ids and these words only, for the log).
 */
export function settleFollows(answers, follows, { fields, filled = [] } = {}) {
  const rows = (Array.isArray(follows) ? follows : []).filter((row) => row?.field && row.on && row.field !== row.on), typeOf = new Map((fields || []).map((f) => [f.field, f.type]));
  const now = new Map(answers.map((a) => [a.field, a])), shown = new Map(filled.map((row) => [row.field, row.value])), said = new Map();
  const above = (id) => { const a = now.get(id); return a && String(a.value ?? '') !== '' && a.use !== 'kind' ? { value: a.value, sure: a.use !== 'propose' } : shown.has(id) ? { value: shown.get(id), sure: true } : null; };
  for (let round = 0; round <= rows.length; round += 1) {
    const before = said.size;
    for (const { field, on, assumed } of rows) {
      const a = now.get(field), base = above(on);
      if (!a || String(a.value ?? '') === '') continue;
      if (base && plain(base.value) !== plain(assumed)) { now.set(field, held(a, typeOf.get(field))); said.set(field, 'other_answer'); }
      else if (!base?.sure && a.use === 'fill') { now.set(field, { ...a, use: 'propose', guess: undefined }); said.set(field, 'open'); }
    }
    if (said.size === before) break;
  }
  return { answers: answers.map((a) => now.get(a.field) === a || !said.has(a.field) ? a : now.get(a.field)), said: [...said].map(([field, why]) => `${String(field).slice(0, 60)}:${why}`) };
}
