// One match of a check's required form questions against Your details and the standard answers (L2b of #3519): which "Simple form" can apply automatically and which needs the person's details first.
// Why (7 Nov 2026, owner: "Simple form, but can or not be applied automatically", then "B: match once per check"): the questions of every simple form in a check go to the AI's question judgment in ONE small call
// (lib/question-verdicts.js ensure, kept per question, so a question is never judged twice); the code then only compares the verdicts with what is saved. The AI decides what a question means; this file decides nothing about words.
import * as verdicts from './question-verdicts.js';
import * as questions from './questions.js';
import {claudeAi} from './question-ai.js';
import {factsOf} from './base-facts.js';
import {keyOf, looksLikeFieldId} from '../renderer/question-filter.js';
import {log as appLog} from './log.js';
import * as sharedMeanings from './aliases.js';
import {keysFor} from './contact-keys.js';
import {LABELS} from './contact.js';
import {asksQuestion} from './label-shape.js';

// Which contact detail each label asks for, from the answers already kept on this computer and the shared label meanings: no AI call of its own.
const contactKeys = async (storage, labels) => keysFor(storage, labels, {aliases: await sharedMeanings.lookup(storage).catch(() => [])});

/**
 * What stops a form from being applied automatically, from its required questions' verdicts. Pure.
 * A question only the person can answer (sensitive, or person_only: a consent in their own words, an in-person question) always blocks, whatever its verdict (owner, 14 Nov 2026: such a consent is never ticked for them).
 * Otherwise a question never blocks when it is a consent or belongs to this one job (why this company, a cover letter: the apply step writes those), or when a saved answer covers it, or its Your details fact has a value.
 * A question of Your details with no value blocks as {kind: 'detail', label: <the fact>}; a reusable question nothing saved covers blocks as {kind: 'answer', label: <the question>}; one asking a private trait
 * (sensitive) only the person answers, so it blocks as {kind: 'answer'}. A question with no verdict (the AI is busy or off) is counted in `unjudged`, never guessed; a required box with no question text (only a field id) is counted in `unnamed`.
 * @param {string[]} labels the form's required questions
 * @param {Record<string, object>} judged verdicts by keyOf(label) (lib/question-verdicts.js)
 * @param {{label: string, value: string}[]} facts Your details (lib/base-facts.js)
 * @param {(label: string) => string} contactOf the contact detail a label asks for, by its Your details name, or ''. Why (13 Dec 2026): an empty one is no fact the AI can name, so "Phone *" came back as a question in
 *   the person's own words; the answers page never takes a contact field, so "Answer it" opened nothing. Empty, it blocks as that detail.
 * @returns {{missing: {kind: 'detail'|'answer', label: string, asked: string}[], unjudged: number, unnamed: number}}
 */
export function missingOf(labels, judged, facts, contactOf = () => '') {
  const has = new Set(facts.filter(fact => String(fact.value ?? '').trim()).map(fact => fact.label));
  const missing = [];
  let unjudged = 0, unnamed = 0;
  const add = item => { if (!missing.some(each => each.kind === item.kind && each.label === item.label)) missing.push(item); };
  for (const label of labels) {
    if (looksLikeFieldId(label)) { unnamed += 1; continue; }   // a required box the page gave no question text (only its field id): it is never judged, so it has its own lasting state, not "busy AI"
    const verdict = judged[keyOf(label)];
    if (!verdict || !verdict.reuse) { unjudged += 1; continue; }
    if (verdict.sensitive === true || verdict.person_only === true) { add({kind: 'answer', label, asked: label}); continue; }
    if (verdict.reuse === 'consent' || verdict.reuse === 'one_job' || verdict.covered_by) continue;
    if (verdict.reuse === 'details') { if (!has.has(verdict.fact)) add({kind: 'detail', label: verdict.fact || label, asked: label}); continue; }
    const detail = contactOf(label);
    add(detail && !has.has(detail) ? {kind: 'detail', label: detail, asked: label} : {kind: 'answer', label, asked: label});
  }
  return {missing, unjudged, unnamed};
}

/**
 * The match of a whole check: `reads` = [{url, questions: string[]}] of its simple forms; returns {[url]: {missing, unjudged}}. One AI call for every question not judged before (nothing when the AI is off:
 * every question is then unjudged). Reads Your details and the standard answers once. Never throws: a failed read of either leaves that part empty, and a failed judgment is logged and leaves every question unjudged (the chip then says "answers not checked", never "can apply automatically").
 * `parts` = {ai, facts, answered, log} in a test.
 */
export async function matchReads(storage, reads, parts = {}) {
  const asked = reads.filter(read => Array.isArray(read.questions) && read.questions.length);
  if (!asked.length) return {};
  const ai = parts.ai || claudeAi(storage);
  const facts = parts.facts || await factsOf(storage).catch(() => null);   // null: not read, so no kept verdict is judged again without them (question-verdicts.js ensure)
  const answered = parts.answered || await questions.standardAnswers(storage).then(groups => verdicts.answeredOf(storage, groups)).catch(() => null);
  const labels = [...new Set(asked.flatMap(read => read.questions))];
  const {verdicts: judged, failed} = await verdicts.ensure(storage, labels, {answered, facts, ai}).catch(error => ({verdicts: {}, failed: error}));
  // A failed judgment leaves its questions unjudged, which the chip says ("answers not checked"); the cause goes to app.log.
  if (failed) (parts.log || appLog)('apply', 'triage: the question judgment failed', {error: String(failed?.message || failed).slice(0, 300)});
  const keys = await (parts.contactKeys || contactKeys)(storage, labels).catch(() => ({})), contactOf = label => (asksQuestion(label) ? '' : LABELS[keys[label] === 'full_name' ? 'first_name' : keys[label]] || '');
  return Object.fromEntries(asked.map(read => [read.url, missingOf(read.questions, judged, facts || [], contactOf)]));
}
