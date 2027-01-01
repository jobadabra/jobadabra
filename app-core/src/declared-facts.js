// A declaration about the person (a public official, a conflict of interest, a criminal record, sanctions, a relative at the company, an agreement that binds them) is written only when a
// line they saved states it. The AI says which questions are declarations (`declares`) and quotes the saved line (`source`); the code finds that line; one short second question, for all of
// a form's declarations together, judges whether the line states this answer. No line, "no", "unsure", a busy AI or no reply: left for the person. "Nothing says so" never becomes "No".
// Why (20 Dec 2026, the owner's runs): a required public-official question was answered on 4 jobs, because any fact the AI named (answer-facts.js typeGuess) was believed unchecked.
// The one exception is the owner's (18 Dec 2026, #4860): "have you worked here before" is "No" from the CV's full employment history (fact "employment_history").
// Used by extension.js answerForm and kept-recheck.js. Guarded by app-core/test/declared-facts.test.js.

import { regionsOf } from './country-names.js';
import { cutLineOf } from './same-question.js';

/** What the answer call adds to each answer: the AI's reading of the question, and the saved line its answer rests on. */
export const DECLARES_SCHEMA = { declares: { type: 'string', enum: ['none', 'person', 'worked_here'] }, source: { type: 'string' } };
// Why (21 Dec 2026, Amboss QA): supporting teams who use a tool does not establish that the candidate operates it, or that they have no hands-on experience.
export const DECLARES_RULE = `declares: "person" when the question asks the applicant to declare something about themselves that only they can state, in whatever language, wording and kind of control (a public official or close to one, a conflict of interest, a criminal record or proceedings, sanctions, a relative or friend at the company, an agreement or duty that binds them, a registration, a need for accommodation); "worked_here" when it asks whether they work or worked for this employer before; "none" for every other question (work permit, sponsorship, place, pay, notice, languages, skills, voluntary gender, ethnicity, disability or veteran questions, a consent). Also use declares: "person" for a choice that describes the depth or scope of their experience with a particular skill, tool or kind of work. Match the duties in the saved line to the scope of the choice: supporting teams that use a technology, operating it, and having no hands-on experience are distinct. No mention of direct operation does not establish no experience. source: for "person" and "worked_here", the exact line of <profile>, <standard_answers>, the CV facts or the applicant's own answer for this job that states the answer, copied word for word; never the kit, never a line marked (new), (guess) or (two answers: ...), never a conclusion from silence. When no line states it: value "", source "". For a yes/no question answered from fact "home_location", the saved line that holds the home. "" for every other question. This holds for a field with a kept_value too.`;

const CHECK_SCHEMA = { type: 'object', additionalProperties: false, required: ['verdicts'], properties: { verdicts: { type: 'array', items: { type: 'object', additionalProperties: false,
  required: ['id', 'states'], properties: { id: { type: 'integer' }, states: { type: 'string', enum: ['yes', 'no', 'unsure'] } } } } } };
export const CHECK_INSTRUCTIONS = `A job application form asks the applicant to declare things about themselves. For each item you get the form's question, the answer about to be given, and a line the applicant saved.
Judge one thing: does the saved line itself state this answer to this question? Any language.
- "yes": a reader of the line alone knows the applicant gives this answer to this question, for the whole of what it asks (the same people, time and scope, or wider).
- "no": the line is about something else, states another answer, or covers only part of the question. A line that does not mention the matter never states "No" to it.
- "unsure": anything else.
A line that says where the applicant lives states one thing: where they live now. It states "Yes" or "No" to a question that asks only whether they live or are based in a place ("job_place" is the job's own place, for a question that speaks of the job's location without naming it; with no job_place such a question is "unsure"). A question about the future or an intention (where they will, plan or want to live or work from, or would move to) is not stated by where they live now: judge "no". It never states anything about a permit, a visa, a citizenship, a legal or permanent residency status, the right to work, how long they have lived there or a move: for a question that asks one of these, alone or together with where they live, judge "no".
Answer every id.`;

const CHOICES = ['select', 'radio', 'combobox'];
export const APP_WORDS = /\((?:new|guess|two answers:[^()]*)\)|❓/i;   // our own marks on the answers page (desktop/renderer/answers-model.js withState, open questions), never page wording
// Words and figures only: the AI copies a line with its bullet, table bars, bold or quote marks, or without them (measured 20 Dec 2026: every quote of a saved answer came with its "- ").
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The lines a declaration may rest on: the person's Profile, standard answers, own answers for this job ([{question, answer}]) and the CV's facts; never a line the app wrote and nobody confirmed. */
export function savedLines({ profile = '', standard = '', cvFacts = '', mine = [] } = {}) {
  return [profile, standard, cvFacts, ...mine.map(({ question, answer }) => `${question}: ${answer}`)].join('\n').split('\n')
    .map((line) => line.replace(/^\s*[-*•]\s+/, '').trim()).filter((line) => line && !APP_WORDS.test(line));
}
// "Do you live in Switzerland?" answered "Yes" from the saved home (20 Dec 2026, two held jobs): one of the form's choices that names no country. The first call's word that the question is about the home is not
// enough (Claude's review of #5007: a permit question named "home" would be typed): the second question reads the question, the answer and the saved line together.
// Why (owner, 23 Dec 2026): a home answer only suggested is read the same way, and typed only when the saved line states it.
const isHome = (a, field) => ['fill', 'propose'].includes(a.use) && a.category === 'knockout' && a.fact === 'home_location' && !!field?.options?.includes(a.value) && !regionsOf(a.value).length;
/** True when the answer call was asked to quote a saved line for this answer (DECLARES_RULE: a declaration, worked here, a yes/no about the home); for every other question it is told to send none. */
export const sourceAsked = (a, field) => ['person', 'worked_here', 'stated'].includes(a.declares) || isHome(a, field);
/** The whole saved line that holds the quoted words, '' when none does; a quote under 8 characters ("No") shows nothing. */
export function lineOf(source, lines) {
  const quote = plain(source);
  return quote.length < 8 ? '' : lines.find((line) => ` ${plain(line)} `.includes(` ${quote} `)) || cutLineOf(source, lines);   // a line saved under a cut question (A334)
}

/** True when an answer with a value can be a declaration by its control's shape: a choice, a tick, or a short answer to a written question. For an answer that does not say (`declares` missing): "not known" is never "ordinary". */
export const canDeclare = (a, field) => !['contact', 'written', 'demographic'].includes(a.category) && String(a.value ?? '') !== '' && !!field && (['checkbox', 'select', 'radio', 'combobox'].includes(field.type) || !!field.options?.length
  || (/[?？؟;]\s*\*?\s*$/.test(field.label || '') && String(a.value ?? '').length <= 80));
// A consent that rests on a fact of the person's is a declaration even when the reading forgot to say so: accepted only with the saved line.
const isDeclared = (a) => a.declares === 'person' || (a.category === 'consent' && String(a.value ?? '') !== '' && !!a.fact && a.fact !== 'none') || (a.declares === 'worked_here' && a.fact !== 'employment_history') || (a.fact === 'relatives_at_this_company');
/** The answer taken out and left for the person: no value, no suggestion, and the page is marked so the Submit gate waits (extension/page/categories.js). */
export const held = (a, type) => ({ ...a, value: '', use: 'propose', guess: undefined, fact: 'none', declares: 'held',
  category: ['legal', 'consent'].includes(a.category) && !CHOICES.includes(type) ? 'legal' : 'knockout' });   // a lone tick stays the person's own agreement

// What became of an answer about where the person lives, by a fixed name and nothing of the question or answer: a run's log says which condition left it a suggestion (31 Dec 2026).
function homeWhy(a, field, row, { stated, replied, place }) {
  if (!row) return !field?.options?.includes(a.value) ? `not_a_choice:${field?.options?.length || 0}` : regionsOf(a.value).length ? 'names_region' : 'not_read';
  if (!row.line) return 'no_saved_line';
  if (stated) return 'stated';
  return !replied ? 'no_reply' : place ? 'not_stated' : 'not_stated_no_place';
}

/**
 * The answers with every declaration either resting on a saved line ('stated') or left ('held', no value); a yes/no about where the person lives is 'stated' the same way, or only proposed.
 * `place`: the job's own place, '' when not known.
 * `client`, `model`: the answer call's own AI, asked at most once, and only for answers whose line is really saved. -> {answers, usage, asked, held}.
 */
export async function settleDeclared(answers, { fields, lines, client, model, place = '' }) {
  const byId = new Map(fields.map((f) => [f.field, f]));
  const rows = answers.map((a) => (isDeclared(a) || isHome(a, byId.get(a.field)) ? { home: !isDeclared(a), line: String(a.value ?? '') === '' ? '' : lineOf(a.source, lines) } : null));
  const items = rows.flatMap((row, id) => (row?.line ? [{ id, question: byId.get(answers[id].field)?.label || '', options: byId.get(answers[id].field)?.options,
    answer: byId.get(answers[id].field)?.type === 'checkbox' ? (answers[id].value === 'checked' ? 'ticked (yes)' : 'not ticked (no)') : answers[id].value, saved: row.line, ...(place && answers[id].fact === 'home_location' ? { job_place: place } : {}) }] : []));
  let usage = null, stated = new Set(), replied = false;
  if (items.length) {
    const response = await client.messages.create({ model, max_tokens: 2000, system: CHECK_INSTRUCTIONS, messages: [{ role: 'user', content: JSON.stringify(items) }],
      output_config: { format: { type: 'json_schema', schema: CHECK_SCHEMA } } }, { headers: { 'x-jp-action': 'answer' } }).catch(() => null);
    usage = response?.usage || null;
    try {
      const { verdicts } = JSON.parse(response.content.find((block) => block.type === 'text').text);
      stated = new Set(items.map((item) => item.id).filter((id) => { const own = verdicts.filter((v) => v.id === id); return own.length === 1 && own[0].states === 'yes'; }));
      replied = true;
    } catch { stated = new Set(); }   // no readable verdict: nothing is stated
  }
  const holds = [];
  const out = answers.map((a, id) => {
    if (!rows[id]) return a.declares === 'stated' ? { ...a, declares: undefined } : a;   // only this function says "stated"
    if (rows[id].home) return stated.has(id) ? { ...a, use: 'fill', guess: undefined, declares: 'stated' } : { ...a, use: 'propose', guess: undefined };
    const type = byId.get(a.field)?.type;
    if (!stated.has(id) || (a.category === 'legal' && !CHOICES.includes(type))) {
      // Fixed names and a count, for the run's log: why it was left, never the question or the answer.
      holds.push(`${!rows[id].line ? 'no_saved_line' : stated.has(id) ? 'legal_box' : !replied ? 'no_reply' : 'not_stated'}:${type || 'unknown'}:${byId.get(a.field)?.options?.length || 0}`);
      return held(a, type);
    }
    // Why (owner, 23 Dec 2026, "All, never ask"): a statement to accept whose fact a saved line states stays a consent, so the Consent boxes setting decides it, never an ordinary answer.
    if (a.category === 'consent') return { ...a, declares: 'stated' };
    return { ...a, category: 'knockout', fact: a.fact && a.fact !== 'none' ? a.fact : 'other_saved', declares: 'stated' };
  });
  const homes = answers.flatMap((a, id) => (a.category === 'knockout' && a.fact === 'home_location' && String(a.value ?? '') !== '' && (!rows[id] || rows[id].home) ? [homeWhy(a, byId.get(a.field), rows[id], { stated: stated.has(id), replied, place })] : []));
  return { answers: out, homes, holds, usage, asked: items.length, held: out.filter((a) => a.declares === 'held').length };
}

/** An answer whose engine left `declares` out (it did not hold to the schema) and that can be a declaration: shown for the person to confirm, never typed. Runs after every floor, so none types it again (typeGuess; Codex review on #4991). */
export const holdUnjudged = (answers, fields) => answers.map((a) => (!a.declares && a.use === 'fill' && !['legal', 'consent'].includes(a.category) && canDeclare(a, fields.find((f) => f.field === a.field)) ? { ...a, use: 'propose', guess: undefined } : a));

/** The declarations left for the person, as kinds with no value: the page marks them (extension/page/categories.js) and the Submit gate reads the mark. */
export const heldKinds = (answers, known) => answers.filter((a) => a.declares === 'held' && a.category !== 'legal' && known.has(a.field))
  .map(({ field, category, differs, permit_read }) => ({ field, value: '', category, use: 'kind', declares: 'held', ...(differs ? { differs } : {}), ...(permit_read ? { permit_read } : {}) }));
