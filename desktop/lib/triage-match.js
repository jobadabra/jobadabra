// One match of a check's required form questions against Your details and the standard answers (L2b of #3519): which "Simple form" can apply automatically and which needs the person's details first.
// Why (7 Nov 2026, owner: "Simple form, but can or not be applied automatically", then "B: match once per check"): the questions of every simple form in a check go to the AI's question judgment in ONE small call
// (lib/question-verdicts.js ensure, kept per question, so a question is never judged twice); the code then only compares the verdicts with what is saved. The AI decides what a question means; this file decides nothing about words.
import * as verdicts from './question-verdicts.js';
import * as questions from './questions.js';
import {claudeAi} from './question-ai.js';
import {factsOf} from './base-facts.js';
import {keyOf, looksLikeFieldId, onForm} from '../renderer/question-filter.js';
import {log as appLog} from './log.js';
import * as sharedMeanings from './aliases.js';
import {keysFor} from './contact-keys.js';
import {LABELS} from './contact.js';
import {asksQuestion} from './label-shape.js';
import {readinessEvidence} from './readiness-evidence.js';

// Which contact detail each label asks for, from the answers already kept on this computer and the shared label meanings: no AI call of its own.
async function contactKeys(storage, labels) {
  const aliases = await sharedMeanings.lookup(storage).catch(() => []), found = {};
  for (let at = 0; at < labels.length; at += KEYS_AT_ONCE) Object.assign(found, await keysFor(storage, labels.slice(at, at + KEYS_AT_ONCE), {aliases}));
  return found;
}
const KEYS_AT_ONCE = 40;   // what keysFor reads in one go (lib/contact-keys.js)
// label -> the contact detail it asks for, by its Your details name, or ''.
async function contactsOf(storage, labels, read = contactKeys) {
  const keys = await read(storage, labels).catch(() => ({}));
  return label => (asksQuestion(label) ? '' : LABELS[keys[label] === 'full_name' ? 'first_name' : keys[label]] || '');
}

// Whether a judged question needs nothing from the person: a saved answer covers it, or the apply step writes or ticks it for this one job. A question answered by choosing (`picked`) is never written for them.
function settled(verdict, label, picked, saved) {
  if (verdict.covered_by && (!verdict.support || verdict.reuse === 'reusable')) return true;
  if (!picked && !verdict.support && onForm(verdict)) return true;
  return verdict.reuse !== 'details' && (picked || verdict.reuse === 'reusable') && saved.has(keyOf(label));
}

// A question left for the person, marked when only its form can take the answer: Needs you then neither names nor counts it (A61, seen live 21 Dec 2026).
const answerOf = (label, verdict, suggestion) => ({kind: 'answer', label, asked: label,
  ...(onForm(verdict) || verdict.onlyJob ? {formOnly: true} : {}), ...(suggestion ? {suggestion} : {})});

function suggestionOf(support, evidence) {
  if (support?.kind !== 'suggestion') return undefined;
  const row = evidence.rows[support.source - 1];
  return row && {value: support.value, source: row.source, quote: row.text.slice(support.at, support.at + support.length)};
}

const COVERED_BY_EVIDENCE = Symbol('covered by evidence');

function gapOf(label, verdict, {has, saved, picked, contactOf, evidence}) {
  // Why (owner, 18 Dec 2026: "Yes, your saved answer counts"; 21 Dec 2026: a consent among them is marked as the form's own): the person's saved answer covers a sensitive question.
  // An own-words consent or an in-person question stays theirs on each form (owner, 14 Nov 2026).
  if (verdict.person_only === true || (verdict.sensitive === true && !saved.has(keyOf(label)))) return answerOf(label, verdict);
  if (settled(verdict, label, picked, saved)) return null;
  const currentEvidence = evidence?.key && verdict.evidenceKey === evidence.key;
  const support = currentEvidence && verdict.reuse === 'reusable' && !verdict.onlyJob ? verdict.support : null;
  if (support?.kind === 'direct') return COVERED_BY_EVIDENCE;
  if (verdict.support) return answerOf(label, verdict, suggestionOf(support, evidence));
  const detail = verdict.reuse === 'details' ? verdict.fact : contactOf(label);
  if (has.has(detail)) return null;
  return detail || verdict.reuse === 'details' ? {kind: 'detail', label: detail || label, asked: label} : answerOf(label, verdict);
}

/**
 * What stops a form from being applied automatically, from its required questions' verdicts. Pure.
 * A question only the person can answer (sensitive, or person_only: a consent in their own words, an in-person question) blocks whatever its verdict (owner, 14 Nov 2026: such a consent is never ticked for them),
 * except a sensitive one whose answer the person saved in these very words (`saved`; owner, 18 Dec 2026).
 * Otherwise a question never blocks when it is a consent or belongs to this one job (why this company, a cover letter: the apply step writes those), or when a saved answer covers it, or its Your details fact has a value.
 * A question of Your details with no value blocks as {kind: 'detail', label: <the fact>}; a reusable question nothing saved covers blocks as {kind: 'answer', label: <the question>}; one asking a private trait
 * (sensitive) only the person answers, so it blocks as {kind: 'answer'}. A question with no verdict (the AI is busy or off) is counted in `unjudged`, never guessed; a required box with no question text (only a field id) is counted in `unnamed`.
 * @param {string[]} labels the form's required questions
 * @param {Record<string, object>} judged verdicts by keyOf(label) (lib/question-verdicts.js)
 * @param {{label: string, value: string}[]} facts Your details (lib/base-facts.js)
 * @param {(label: string) => string} contactOf the contact detail a label asks for, by its Your details name, or ''. Why (13 Dec 2026): an empty one is no fact the AI can name, so "Phone *" came back as a question in
 *   the person's own words; the answers page never takes a contact field, so "Answer it" opened nothing. Empty, it blocks as that detail.
 * @param {Set<string>} saved the questions the answers page answers in these very words (lib/questions.js answeredKeys): a reusable one is covered, with no judgment needed
 * @param {number[]} picks places in `labels` of the questions answered by choosing (a menu, a Yes/No pair, options): the apply step can write a text for this one job or tick an agreement, but not choose for the person,
 *   so a one_job or consent question among them blocks unless a saved answer covers it (13 Dec 2026, seen live: "Have you ever been employed by us?" in a menu)
 * @returns {{missing: {kind: 'detail'|'answer', label: string, asked: string, formOnly?: true}[], unjudged: number, unnamed: number}}
 */
export function missingOf(labels, judged, facts, contactOf = () => '', saved = new Set(), picks = [], evidence) {
  const has = new Set(facts.filter(fact => String(fact.value ?? '').trim()).map(fact => fact.label));
  const missing = [];
  let unjudged = 0, unnamed = 0, evidenceCovered = false;
  const add = item => { if (!missing.some(each => each.kind === item.kind && each.label === item.label)) missing.push(item); };
  for (const [at, label] of labels.entries()) {
    if (looksLikeFieldId(label)) { unnamed += 1; continue; }   // a required box the page gave no question text (only its field id): it is never judged, so it has its own lasting state, not "busy AI"
    const verdict = judged[keyOf(label)];
    if (!verdict || !verdict.reuse) { unjudged += 1; continue; }
    const gap = gapOf(label, verdict, {has, saved, picked: picks.includes(at), contactOf, evidence});
    if (gap === COVERED_BY_EVIDENCE) evidenceCovered = true;
    else if (gap) add(gap);
  }
  return {missing, unjudged, unnamed, ...(evidenceCovered ? {evidenceCovered} : {})};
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
  const {facts, answered, saved, evidence} = await heldBy(storage, parts);
  const labels = [...new Set(asked.flatMap(read => read.questions))];
  const {verdicts: judged, failed} = await verdicts.ensure(storage, labels, {answered, facts, ai, evidence}).catch(error => ({verdicts: {}, failed: error}));
  // A failed judgment leaves its questions unjudged, which the chip says ("answers not checked"); the cause goes to app.log.
  if (failed) (parts.log || appLog)('apply', 'triage: the question judgment failed', {error: String(failed?.message || failed).slice(0, 300)});
  const contactOf = await contactsOf(storage, labels, parts.contactKeys);
  return Object.fromEntries(asked.map(read => [read.url, missingOf(read.questions, judged, facts || [], contactOf, saved, read.picks, evidence)]));
}

// What is saved now: Your details, the standard answers, and the words of every question the answers page answers. null: not read, so no kept verdict is judged again without them (question-verdicts.js ensure).
async function heldBy(storage, parts) {
  const [facts, answered, saved] = await Promise.all([parts.facts || factsOf(storage).catch(() => null),
    parts.answered || questions.standardAnswers(storage).then(groups => verdicts.answeredOf(storage, groups)).catch(() => null), questions.answeredKeys(storage).catch(() => new Set())]);
  const evidence = await readinessEvidence(storage, facts || [], verdicts.cached(storage), parts.log || appLog);
  return {facts, answered, saved, evidence};
}

const MOST_ASKED = 16;   // questions one saved answer may send to the AI again, those most jobs wait for first; the rest stay as they were

/**
 * The stored checks compared again after a saved answer or detail: matchReads's answer, but only the questions the change can have settled go to the AI. Everything else is read from the kept verdicts.
 * Why (13 Dec 2026, measured): a filled phone number is a new fact, and a new fact makes every kept verdict old (lib/question-verdicts.js ensure), so 50 stored jobs asked about all their questions again. Never throws.
 */
export async function compareReads(storage, reads, parts = {}) {
  const {facts: factsNow, answered, saved, evidence} = await heldBy(storage, parts), facts = factsNow || [], known = verdicts.cached(storage), labels = [...new Set(reads.flatMap(read => read.questions))];
  const contactOf = await contactsOf(storage, labels, parts.contactKeys), waits = label => reads.filter(read => read.questions.includes(label)).length;
  const asks = labels.filter(label => settledBy(known[keyOf(label)], {facts, detail: contactOf(label), saved: saved.has(keyOf(label)), evidence})).sort((a, b) => waits(b) - waits(a)).slice(0, MOST_ASKED);
  // The open questions judged with today's details go along: ensure asks them again only when the saved answers changed, at most 20 in one call. Those of older details stay out: ensure would ask them all.
  const sig = facts.map(fact => fact.label).sort().join('|'), open = labels.filter(label => factsNow && isOpen(known[keyOf(label)], saved.has(keyOf(label))) && known[keyOf(label)].sig === sig);
  const {verdicts: judged} = asks.length || open.length ? await verdicts.ensure(storage, [...new Set([...asks, ...open])], {answered, facts: factsNow, evidence, ai: parts.ai || claudeAi(storage)}).catch(() => ({verdicts: known})) : {verdicts: known};
  return Object.fromEntries(reads.map(read => [read.url, missingOf(read.questions, judged, facts, contactOf, saved, read.picks, evidence)]));
}

// Whether a question still open may be settled by a fact saved since it was judged (`sig`: the facts of then): a contact detail settles only the questions that ask for it; any other fact, or a changed right to work, may settle any of them. Pure.
function settledBy(entry, {facts, detail, saved, evidence}) {
  if (!entry?.reuse) return true;   // never judged
  if (!isOpen(entry, saved)) return false;
  if (evidence.key && entry.evidenceKey !== evidence.key && !detail) return true;
  const then = new Set(String(entry.sig || '').split('|')), filled = facts.filter(fact => String(fact.value ?? '').trim());
  const row = entry.asks && filled.find(fact => fact.label === (entry.row || entry.fact));
  return filled.some(fact => !then.has(fact.label) && (fact.label === detail || !CONTACTS.has(fact.label))) || !!row && String(row.value) !== String(entry.from || '');
}
// A judged question that still waits for an answer the AI could recognise. Pure.
const isOpen = (entry, saved) => entry?.reuse === 'reusable' && !entry.covered_by && !entry.sensitive && !entry.person_only && !saved;
const CONTACTS = new Set(Object.values(LABELS));
