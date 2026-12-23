// A question about who the person is (age, gender, origin, orientation, health) is answered only by the form's own decline option or by something they saved, never by a guess.
// The AI judges, in any language: it gets the question, its options, the answer about to be typed and the saved lines, and says decline, saved or neither. The code checks that a
// decline is one of the form's own options (or a box ticked) and that a saved answer names a line that is really saved. Anything else, an unreadable reply or no AI included,
// is left to the person: no value, no suggestion. Why (A240, 23 Dec 2026, seen live): age, gender and ethnicity were filled on a form beside nothing saved; the rule lived only in
// the first call's prompt. Used by extension.js answerForm and answer-route.js (a restored answer). The person's own answers (`mine`) are never read. Guard: app-core/test/demographic-check.test.js.
import { lineOf } from './declared-facts.js';

const SCHEMA = { type: 'object', additionalProperties: false, required: ['verdicts'], properties: { verdicts: { type: 'array', items: { type: 'object', additionalProperties: false,
  required: ['id', 'line', 'says'], properties: { id: { type: 'integer' }, line: { type: 'string' }, says: { type: 'string', enum: ['decline', 'saved', 'neither'] } } } } } };
export const DEMOGRAPHIC_INSTRUCTIONS = `A job application form is about to be filled for an applicant. These questions ask who the applicant is (age, gender, origin, sexual orientation, health, disability, veteran status and the like). Nothing about that may be guessed.
You get "saved": the lines the applicant saved about themselves, and "answers": the form's question, its options and the answer about to be given. Any language. For each answer:
- says "decline": the answer itself declines to say (prefer not to say, do not wish to answer). An answer that states anything about the applicant is not a decline, "no" and "none" included.
- says "saved": a saved line states this answer outright. Copy that line word for word into "line". Never work it out from a name, a photo, a school or job date, a language or a place.
- says "neither": everything else, and whenever in doubt.
"line" is "" unless says is "saved". Answer every id.`;

const left = (a) => ({ ...a, value: '', use: 'kind', guess: undefined, fact: 'none' });
const declines = (answer, field) => (field?.options?.length ? field.options.includes(answer.value) : field?.type === 'checkbox' && answer.value === 'checked');
const isWho = (a) => a.category === 'demographic' && !a.mine && String(a.value ?? '') !== '';
// `proven`: what let an answer through, kept with it: 'decline', or the saved line. A restored one is checked against that in code, with no AI call; a line since changed or removed reads it again.
const still = (a, field, lines) => (a.proven === 'decline' ? declines(a, field) : lines.includes(a.proven));

/** The proof the reply's verdict gives for typing this answer: 'decline', the saved line, or ''. */
function proofOf(verdict, answer, field, lines) {
  if (verdict?.says === 'decline') return declines(answer, field) ? 'decline' : '';
  const line = String(verdict?.line ?? '').trim();
  return verdict?.says === 'saved' ? (lines.includes(line) ? line : lineOf(line, lines)) : '';
}

/**
 * `answers` with every demographic value either allowed (typed) or left to the person. `lines`: declared-facts.js savedLines. One call for the whole form, none without such a value.
 * `restored`: the answers come from an earlier fill, so their `proven` is believed; a new AI answer's never is.
 * -> {answers, usage, said: ['<field id>:declined' | '...:saved answer' | '...:left to the person']} (ids and these words only, never a value: the log's line).
 */
export async function settleDemographics(answers, { fields, lines, client, restored = false, model = 'claude-sonnet-5-5' }) {
  const byId = new Map(fields.map((f) => [f.field, f]));
  // A new answer only suggested is dropped by extension.js's own floor; a restored one could still be shown, so it is read.
  const items = answers.flatMap((a, id) => (isWho(a) && (restored || a.use !== 'propose') && !(restored && a.proven && still(a, byId.get(a.field), lines)) ? [{ id, question: byId.get(a.field)?.label || '', options: byId.get(a.field)?.options,
    answer: byId.get(a.field)?.type === 'checkbox' ? (a.value === 'checked' ? 'ticked (yes)' : 'not ticked (no)') : a.value }] : []));
  if (!items.length) return { answers, usage: null, said: [] };
  const response = client ? await client.messages.create({ model, max_tokens: 2000, system: DEMOGRAPHIC_INSTRUCTIONS, messages: [{ role: 'user', content: JSON.stringify({ saved: lines, answers: items }) }],
    output_config: { format: { type: 'json_schema', schema: SCHEMA } } }, { headers: { 'x-jp-action': 'answer' } }).catch(() => null) : null;
  let verdicts = [];
  try { verdicts = [JSON.parse(response.content.find((block) => block.type === 'text').text).verdicts].flat(); } catch { verdicts = []; }   // no readable reply: every one is left
  const said = [], waiting = new Set(items.map((item) => item.id));
  const out = answers.map((a, id) => {
    if (!waiting.has(id)) return a;
    const own = verdicts.filter((v) => v?.id === id), proven = own.length === 1 ? proofOf(own[0], a, byId.get(a.field), lines) : '';
    said.push(`${String(a.field).slice(0, 60)}:${!proven ? 'left to the person' : proven === 'decline' ? 'declined' : 'saved answer'}`);
    return proven ? { ...a, use: 'fill', guess: undefined, proven } : left(a);
  });
  return { answers: out, usage: response?.usage || null, said };
}
