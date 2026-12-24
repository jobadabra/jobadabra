// Answer once is an inbox (owner, 17 Oct 2026): each answer goes to its one home. A fact of Your details (right to work, notice, the salary you
// state, a language) becomes a line of that section (lib/profile-sections.js); anything else stays a standard answer (lib/questions.js). The AI
// picks only the home (lib/fact-join.js, with the move's own words), never the value; no AI or a failed call: it stays a standard answer, except a question that is a fact's own label (factHomeOf).
// A line already there with the same label is replaced (the newer answer wins: you just typed it). Guarded by test/unit/main/answer-home.test.js.
import * as sections from './profile-sections.js';
import {keepGiven} from './fact-history.js';
import {JOINS, placeAnswer} from './fact-join.js';
import {LINE_RULES} from './profile-move.js';
import {noteJoined} from './question-verdicts.js';
import {COMPOSITE} from '../renderer/question-kind.js';
import {CATALOG} from './fact-catalog.js';

const same = text => String(text || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
export const HOME_NAMES = Object.fromEntries(Object.entries(sections.SECTIONS).map(([key, heading]) => [key, `Your details → ${heading}`]));

/**
 * A question that is the very label of a Your details fact ("Notice period") and was answered with that fact's own control (the mark's kind = the catalogue's kind: a duration box) lives on that fact's
 * line: the catalogue's label is the name a line is saved under and matched by (lib/fact-catalog.js) and the control returns an exact value, so this is an identity, not a judgment, and costs no AI call.
 * A text box (a sentence may be prose, which never moves) and a zone (fixed statuses) are left to the AI's word.
 * Why (7 Nov 2026, #3515, AI persona run 42397491150): with no AI the answer stayed on the answers page, and Availability & compensation, which promises the notice period, never showed what the person saved.
 * -> a section key, or ''.
 */
export const factHomeOf = (question, mark) => CATALOG.find(fact => fact.kind !== 'per_country' && fact.kind !== 'text' && mark?.kind === fact.kind && same(fact.label) === same(question))?.home || '';

/**
 * The Your details fact whose catalogue label is this question, whatever its kind ("Notice period"), or null: such a question is the fact, asked in Fill your details, so What we learned never lists it as a learning
 * (the same place the AI's 'details' verdict sends it: lib/question-lists.js). Why (7 Nov 2026, #3514, AI persona runs 42397493597, 42397491150, 42397498182): with no AI there is no verdict, and the bare label showed in both lists.
 */
export const factLabelled = question => CATALOG.find(fact => same(fact.label) === same(question)) || null;

const NOWHERE = {home: '', fact: '', says: ''};
const placeOf = async (question, value, ai, lines) => { if (!(ai.client || ai.apiKey)) return NOWHERE; try { return await placeAnswer(question, value, lines, ai, LINE_RULES); } catch { return NOWHERE; } };

/**
 * Saves an answer at its one home. One that states a fact Availability & compensation already holds joins that fact: the same answer adds no line, and a fact nobody answered takes it on its own line. Another answer to the same fact is written
 * beside it, both as they were given, until the person chooses. Either way the wording is noted as one more way a form asks it (lib/question-verdicts.js noteJoined). A wording with a line of its own keeps that line, with the newer answer.
 * -> the section's key once the answer reads back there, or '' (a standard answer, or it could not be written).
 */
export async function saveHome(storage, question, value, {ai = {}, mark = null, fetcher, save} = {}) {
  if (!question || !value) return '';
  const own = factHomeOf(question, mark);
  if (own) return await writeHome(storage, own, question, value, fetcher, save, mark.kind) ? own : '';   // a fact's own control keeps its kind mark on the line (Notice period [duration])
  if (!(ai.client || ai.apiKey)) return '';
  const lines = (await sections.read(storage, fetcher).catch(() => ({})))[JOINS] || [];
  const {home, fact, says} = await placeOf(question, value, ai, lines);
  if (!home) return '';
  // Invariant: the fact's line is read again after the AI's word. Changed meanwhile, or not readable before: nothing is joined, so an answer the AI never saw is neither replaced nor taken for the same.
  const valueIn = list => list.find(line => same(line.label) === same(fact))?.value || '';
  const joins = !!fact && same(fact) !== same(question) && valueIn((await sections.read(storage, fetcher))[JOINS] || []) === valueIn(lines), hasLine = lines.some(line => same(line.label) === same(question));
  const there = joins && !hasLine && says === 'same';   // the fact says it already, in its own words
  if (!there && !await writeHome(storage, home, joins && !hasLine && says === 'open' ? fact : question, value, fetcher, save)) return '';
  if (joins) noteJoined(storage, question, fact, hasLine && says === 'same' ? [valueIn(lines), value] : null);
  if (there) keepGiven(storage, [{question, value, fact, folded: true}]);   // its own words, which no line holds
  return home;
}

// Writes the line into its section and reads it back. -> true when it is there (then the caller may remove the open question), false otherwise.
// kind: the line's own kind for a base fact that has one (a zone's status is "[per country]", #2322); '' for words.
export async function writeHome(storage, home, question, value, fetcher, save = sections.save, kind = '') {
  const current = (await sections.read(storage, fetcher))[home] || [];
  const kept = current.filter(line => same(line.label) !== same(question));
  keepGiven(storage, current.filter(line => same(line.label) === same(question) && same(line.value) !== same(value)).map(line => ({question: line.label, value: line.value})));
  await save(storage, home, [...kept, {label: question, value, ...(COMPOSITE.includes(kind) ? {kind} : {})}], fetcher);
  return ((await sections.read(storage, fetcher))[home] || []).some(line => same(line.label) === same(question) && same(line.value) === same(value));
}
