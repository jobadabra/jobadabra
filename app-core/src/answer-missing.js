// A field the AI was asked about and left out of its answer: found by code, asked once more, and if still missing marked "unanswered" (never silent).
// A field it answered weakly (nothing saved settles it, not sure): asked once more to read the saved facts again, on the same engine.
// Used by app-core/src/extension.js answerForm. Guarded by app-core/test/extension.test.js (a dropped field is asked again, then marked).

// The asked fields that no answer names (any category, any value: an empty legal or demographic answer still counts as an answer).
export function missingFields(fields, answers) {
  const named = new Set((Array.isArray(answers) ? answers : []).map((a) => a?.field));
  return fields.filter((f) => !named.has(f.field));
}

// The follow-up note: the same task, only for the fields the first answer skipped.
export const MISSING_NOTE = 'Your first answer left these fields out. Return one answer for EACH field below: the answer if <profile>, <standard_answers> or the kit state it or you can propose one; otherwise value "" with its category (a salutation, gender or other personal-choice question with nothing stated is category "demographic" with value "").';

// What the extension gets for a field that is still missing: a kind with no value and the category "unanswered", so the panel and the pool say "the AI gave no answer".
export const unanswered = (field) => ({ field, value: '', category: 'unanswered', use: 'kind' });

const answersOf = (response) => JSON.parse(response.content.find((block) => block.type === 'text')?.text || '{}');

// The follow-up note for weak answers: the same task, only for the fields the first answer said nothing saved settles.
export const WEAK_NOTE = 'Your first answer said nothing saved settles these fields (fact "none") and was not sure. Read <profile>, <standard_answers>, the CV facts and the search preferences again, in any wording or language: when one of them states the answer or it follows from one, answer with use "fill", that fact key and confidence "high"; when none does, give the same answer as before with fact "none". Return one answer for EACH field below.';

// A weak answer: the AI said nothing saved settles it and was not sure. Legal, demographic, consent and written questions keep their own rules; a restored value is the form's own.
// Why (owner's 0.9.72 fill, 19 Dec 2026): the Free engine answered "What is your notice period?" with fact "none", confidence medium, while the profile said "Notice period / earliest start: 1 month";
// a knockout guess is only proposed (answer-facts.js typeGuess), so it waited for the person. The AI judges it again; the code only asks (CLAUDE.md: a weak AI answer is asked again).
export const weakAnswer = (answer, field) => answer?.fact === 'none' && answer.confidence !== 'high' && !field?.kept_value
  && !['legal', 'demographic', 'consent', 'written', 'unanswered'].includes(answer.category);

// Asks once more for the skipped fields (ask(list, note) -> the AI's response) and adds what comes back to result.answers; then once for the weak answers,
// taking a second answer only where it now rests on a saved fact. -> {retried: how many were asked again, stillMissing: the field ids still unanswered, reread: weak answers asked again, settled: of them, now on a fact}.
export async function askAgainForGaps(fields, result, ask) {
  if (!Array.isArray(result.answers) || !fields.length) return { retried: 0, stillMissing: [], reread: 0, settled: 0 };
  const gone = missingFields(fields, result.answers);
  if (gone.length) {
    const again = await ask(gone, MISSING_NOTE).then(answersOf).catch(() => ({}));
    result.answers = [...result.answers, ...(Array.isArray(again.answers) ? again.answers.filter((a) => gone.some((f) => f.field === a.field)) : [])];
  }
  const byId = Object.fromEntries(fields.map((f) => [f.field, f]));
  const weak = fields.filter((f) => result.answers.some((a) => a.field === f.field && weakAnswer(a, f)));
  let settled = 0;
  if (weak.length) {
    const again = await ask(weak, WEAK_NOTE).then(answersOf).catch(() => ({}));
    const better = new Map((Array.isArray(again.answers) ? again.answers : []).filter((a) => byId[a.field] && a.fact && a.fact !== 'none' && a.value !== '').map((a) => [a.field, a]));
    result.answers = result.answers.map((a) => (weakAnswer(a, byId[a.field]) && better.has(a.field) ? (settled += 1, better.get(a.field)) : a));
  }
  return { retried: gone.length, stillMissing: missingFields(gone, result.answers).map((f) => f.field), reread: weak.length, settled };
}
