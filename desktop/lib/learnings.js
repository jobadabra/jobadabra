// What a form fill teaches about the applicant: one question and answer per topic on the answers page (Profile → What we learned), used by the next fill.
// Why (PR B2, owner 28 Oct 2026: "All of this flow/logic/learning should be heavily controlled/manipulated by the AI. He should interpret meanings. He should
// understand if a learning already exists partially and we should just confirm or extend that learning, or it's a completely new and separate topic"): one
// AI call per fill judges every answer against the existing learnings, given as a closed list: same (evidence only), extends (the AI writes the widened
// answer), conflicts (Two answers), new (a topic of its own), or none of ours: owned (Your details, Strategy), private (right to work, criminal record,
// demographics) or one_job. The code checks the reply's shape and that a picked topic is one of the list, and writes what the verdict says; no word list
// or string compare decides a merge. An answer never changes a record surer than itself, and what the person typed waits until it is placed (lib/waiting-answers.js). Sources: answers the fill's AI wrote (state new, guess when unsure) and what the person typed at Submit (confirmed).
// Plan docs/superpowers/plans/2026-10-28-what-we-learned.md (PR B2). Guarded by test/unit/main/learnings.test.js and learn-later.test.js; prompt cases test/fixtures/learnings-cases.json.
import {KEYS} from '../shared/alias-schema.js';
import {FIELDS, readProfile} from '../renderer/preferences-model.js';
import {changeFor, sections, withState} from '../renderer/answers-model.js';
import {isSecretQuestion, keyOf, looksLikeFieldId} from '../renderer/question-filter.js';
import {labelAsValue} from '../renderer/question-sense.js';
import {applyEdits} from './text-outline-handlers.js';
import {openStore} from './store/index.js';
import {log} from './log.js';
import * as waiting from './waiting-answers.js';

export const MODEL = 'claude-haiku-5-5';
export const VERDICTS = ['same', 'extends', 'conflicts', 'new', 'owned', 'private', 'one_job'];
// Where a new learning is written: its own heading, so it never lands inside another section (lib/questions.js QUESTIONS_HEADING does the same for asks).
export const HEADING = 'Learned from forms';
const MAX_ANSWER = 300, MAX_QUESTION = 120, MAX_ITEMS = 40;
// Why (PR B2, owner 28 Oct 2026: "the employment type should be part of the search strategy"): Strategy's own fields are answered from there, never
// learned. Pay is left out: a salary a form asks to state is a learning per country (seeded from Strategy's minimum later); details-side rows are Your details'.
export const STRATEGY_OWNED = FIELDS.filter(field => field.group !== 'pay' && field.editedIn !== 'details').map(field => field.label);

const SCHEMA = {type: 'object', additionalProperties: false, required: ['verdicts'], properties: {verdicts: {type: 'array', items: {type: 'object', additionalProperties: false,
  required: ['label', 'verdict', 'topic', 'question', 'answer', 'key'], properties: {label: {type: 'string'}, verdict: {type: 'string', enum: VERDICTS},
    topic: {type: 'string'}, question: {type: 'string'}, answer: {type: 'string'}, key: {type: 'string', enum: ['', ...KEYS]}}}}}};
export const INSTRUCTIONS = `A job-application form was just filled. You keep the applicant's learnings: one short question and answer per topic, reused on later forms of ANY employer, whatever their wording or language.
For each answer in <answers> give its verdict against <learnings> (the closed list of existing topics, each with its current answer; an empty answer is a topic still asked):
- "same": a learning on the same topic already says this, however worded. topic: that learning's EXACT question.
- "extends": a learning on the same topic says part of it and this answer adds to it without contradicting it. topic: its EXACT question; answer: the widened answer, short, keeping what the learning said.
- "conflicts": a learning on the same topic says something this answer contradicts. topic: its EXACT question. A topic still asked is never a conflict: say "same".
- "new": no learning has this topic and the applicant would give this answer again on OTHER employers' forms (a stance, a preference, a fact about them). question: a short neutral question naming the topic, in English, naming no employer; answer: the answer, short. Two answers of this form on one new topic get the SAME question.
- "owned": it asks one of <owned> (a fact of the applicant's details or a field of their search strategy), however worded: it is answered from there. topic: that <owned> label, EXACTLY as listed.
- "private": right to work, work permit, visa or sponsorship, criminal record, disability, health, or a demographic / equal-opportunity question (gender, ethnicity, age, veteran status, pronouns): never kept here.
- "one_job": it belongs to this one employer or job (names it or its product, why this company, how they heard of it, applied there before, worked there before when the answer is yes, which office or team, a motivation text), or it is a legal or privacy consent (data processing, terms). Agreeing to a background check or to travel is a stance: a learning.
A "no" to whether the applicant worked for this employer before is a learning, never "one_job" (owner, 18 Dec 2026: a company-free answer is saved as a general fact): question "Have you worked for any employer not listed in your CV?", answer "No" ("same" when that learning already says so).
A salary to state is per country: its question names the country of the job's place in <job> ("Salary expectation in Germany"); a salary for another country is a new topic, never a conflict.
And key: when the question asks for one of these fixed details of the applicant, its key: ${KEYS.join(', ')}; else "".
Answer every label exactly as given; when unsure answer "one_job".`;

const clean = text => String(text ?? '').replace(/\s+/g, ' ').trim();

// One verdict as the code trusts it, or null: an unknown word, a topic the list lacks, a widened answer or a new question that is not there.
function checkedVerdict({verdict, topic = '', question = '', answer = '', key = ''}, {topics, facts}) {
  if (!VERDICTS.includes(verdict)) return null;
  const onTopic = ['same', 'extends', 'conflicts'].includes(verdict), named = verdict === 'new' ? clean(question) : '';
  if (onTopic && !topics.has(topic)) return null;
  if (verdict === 'extends' && !clean(answer)) return null;
  if (verdict === 'new' && (!named || named.length > MAX_QUESTION)) return null;
  const about = onTopic || (verdict === 'owned' && facts.has(topic));
  return {verdict, topic: about ? topic : '', question: named.replace(/[\s:?]+$/, ''), answer: clean(answer).slice(0, MAX_ANSWER), key: KEYS.includes(key) ? key : ''};
}

/**
 * One call: the AI's verdict per answer. answers [{label, value}], learnings [{question, answer}], owned [labels], job {company, place}.
 * -> Map(label -> {verdict, topic, question, answer, key}); a label the AI left out, mangled, or gave a topic not in the list is absent (not judged: nothing
 * learned from it). .usage: the call's tokens.
 */
export async function judge(client, {answers, learnings = [], owned = [], job = {}}) {
  const out = new Map();
  if (!client || !answers.length) return out;
  const response = await client.messages.create({
    model: MODEL, max_tokens: 4000, system: INSTRUCTIONS,
    messages: [{role: 'user', content: `<job>${JSON.stringify({company: clean(job.company), place: clean(job.place)})}</job>\n<owned>${JSON.stringify(owned)}</owned>\n`
      + `<learnings>\n${JSON.stringify(learnings.map(each => ({question: each.question, answer: each.answer.slice(0, MAX_ANSWER)})))}\n</learnings>\n`
      + `<answers>\n${JSON.stringify(answers.map(each => ({label: each.label, answer: each.value})))}\n</answers>`}],
    output_config: {format: {type: 'json_schema', schema: SCHEMA}, effort: 'low'},
  });
  out.usage = response.usage || {};
  if (response.stop_reason === 'max_tokens') return out;
  let verdicts = [];
  try { verdicts = JSON.parse(response.content?.find(block => block.type === 'text')?.text || '{}').verdicts || []; } catch { return out; }
  const labels = new Set(answers.map(each => each.label)), known = {topics: new Set(learnings.map(each => each.question)), facts: new Set(owned)};
  for (const said of verdicts) {
    const checked = labels.has(said.label) && !out.has(said.label) ? checkedVerdict(said, known) : null;
    if (checked) out.set(said.label, checked);
  }
  return out;
}

// The seed's label: the search minimum, given to the learning call like a form's answer (it names the country itself, from <job> place).
export const SEED_LABEL = 'Salary expectation (my search minimum)';
/**
 * Why (PR B2b, plan: "salary seeded from Strategy's minimum"): the salary to state starts as Strategy's Minimum acceptable, a New learning per country.
 * The country is the AI's to read from Strategy's places (free text, any language): the seed goes to the same learning call with them as the job's place,
 * so a salary learning already kept is matched, never doubled. profile: the Profile's outline; done: the seed last judged (settings.salarySeed).
 * -> {answers, place, sig} to judge, or null (no minimum or places, or judged already for these).
 */
export function salarySeed(profile, done = '') {
  const {fields} = readProfile(profile || []);
  const minimum = fields.minimum && !fields.minimum.open ? clean(fields.minimum.value) : '';
  const place = ['countries', 'cities', 'home'].map(key => (fields[key] && !fields[key].open ? clean(fields[key].value) : '')).filter(Boolean).join('; ');
  const sig = `${place}|${minimum}`;
  return minimum && place && sig !== done ? {answers: [{label: SEED_LABEL, value: minimum, state: 'new'}], place, sig} : null;
}

// Why (27, seen live on 0.9.105, 23 Dec 2026): a restart gave six kept forms their answers back, and each was judged again as new: 6 AI calls and 3 records with no new word from anyone.
// 'the earlier fill': how the extension names an answer the app gave back (extension/answer-chain.js withQuote).
const GIVEN_BACK = new Set(['kit', 'the earlier fill']);
/**
 * A fill's answers worth learning from (extension/flow.js debug.answers): the ones the fill's AI wrote, not the kit's (those came from the learnings) nor those given back from an earlier fill (they were judged then), and that
 * the form took (a trace row of that label "filled"). -> [{label, value, state: 'guess' (typed as our own guess, or the AI said it was unsure) | 'new'}].
 */
export function fromFill(run) {
  const filled = new Set((run?.trace || []).filter(row => row.outcome === 'filled').map(row => clean(row.label)));
  const labelOf = answer => clean(answer.question || (run?.debug?.form || []).find(field => field.field === answer.field)?.label);
  const hidden = new Set((run?.private || []).map(clean));   // what the fill marked private is never learned from
  return (run?.debug?.answers || []).filter(answer => answer.source && !GIVEN_BACK.has(answer.source) && filled.has(labelOf(answer)) && !hidden.has(labelOf(answer)) && typeof answer.value === 'string')
    .map(answer => ({label: labelOf(answer), value: answer.value, state: answer.guess || answer.confidence === 'low' ? 'guess' : 'new'}));
}

// The page's learnings: every labelled line or table row with its question, answer and state (the closed topic list the AI picks from).
export function learningsOf(outline) {
  return sections(outline).flatMap(section => section.items.filter(item => item.kind !== 'note' && item.question).map(item => ({item, question: item.question, answer: item.open ? '' : item.value, section: section.title})));
}

// How sure a record is: our guess, what the fill's AI read in the person's own data, what the person said.
const STRENGTH = {guess: 0, new: 1, '': 2};
const sameWords = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

// "new" under a question the list already has is about that record, never a silent drop.
function onListed(verdict, answer, byQuestion) {
  const there = verdict.verdict === 'new' ? byQuestion.get(verdict.question) : null;
  return there ? {...verdict, verdict: sameWords(verdict.answer || answer.value, there.answer) ? 'same' : 'conflicts', topic: verdict.question} : verdict;
}

/** What one answer does to the record it is about, or null when it leaves it alone. -> {value, state, other, count} */
function change(verdict, answer, learning, contest) {
  const mine = STRENGTH[answer.state], kept = learning.item.state || '', held = kept === 'conflict' ? 1 : STRENGTH[kept];
  if (!learning.answer) return {value: answer.value, state: answer.state, count: 'added'};
  if (verdict.verdict === 'same') return mine > held && kept !== 'conflict' ? {value: learning.answer, state: answer.state} : null;   // said again by a surer source
  if (mine < held || (kept === 'conflict' && mine < 2)) return null;
  if (verdict.verdict === 'extends' && kept !== 'conflict' && held < 2) return {value: verdict.answer, state: answer.state || 'new', count: 'extended'};
  if (mine > held) return {value: answer.value, state: answer.state, count: 'added'};
  // As sure as each other. Two guesses: the first stays. Otherwise only the person can say which is right.
  if (!mine || !contest) return null;
  return {value: learning.answer, state: 'conflict', other: verdict.verdict === 'extends' ? verdict.answer : answer.value, count: 'conflicts'};
}

/**
 * What the verdicts write, pure. answers [{label, value, state}] (state: '' typed and so confirmed, 'new' or 'guess' written by the fill's AI); learnings from
 * learningsOf; verdicts from judge. contest: whether a typed answer may put a second answer beside a confirmed one.
 * -> {changes (lib/text-outline-handlers.js applyEdits), evidence [{label, topic}], proposals [{key, phrase}], counts, unplaced [labels that say something else than the record and were not written]}.
 * Invariants: a line changes only as its verdict says; an answer never changes a record surer than itself, so nothing the AI wrote touches a confirmed one.
 * Why (23 Dec 2026): a guess that contradicted a confirmed answer marked it "two answers": letters and CV tailoring leave such a line out (lib/about-you.js), and a form fill reads both answers and cannot tell which is the person's.
 */
export function plan(answers, learnings, verdicts, {after = null, contest = true} = {}) {
  const byQuestion = new Map(learnings.map(each => [each.question, each])), changes = [], evidence = [], proposals = [], unplaced = [], fresh = new Map(), touched = new Set();
  const counts = {same: 0, extended: 0, conflicts: 0, added: 0};
  const addNew = (answer, verdict) => {
    const first = fresh.get(verdict.question);
    if (!first || STRENGTH[answer.state] > STRENGTH[first.state]) fresh.set(verdict.question, {value: verdict.answer || answer.value, state: answer.state});
    evidence.push({label: answer.label, topic: verdict.question});
  };
  const onRecord = (answer, verdict, learning) => {
    const next = touched.has(learning.question) ? null : change(verdict, answer, learning, contest);   // one write per line per fill: the first answer the form gave wins
    if (next) {
      touched.add(learning.question);
      changes.push(changeFor(learning.item, withState(next.value, next.state, next.other)));
      if (next.count) counts[next.count]++;
    }
    if (verdict.verdict === 'same') counts.same++;
    if (next || verdict.verdict === 'same') evidence.push({label: answer.label, topic: learning.question});
    else unplaced.push(answer.label);
  };
  for (const answer of answers) {
    const said = verdicts.get(answer.label);
    if (said?.key) proposals.push({key: said.key, phrase: answer.label});
    const verdict = said && onListed(said, answer, byQuestion), learning = byQuestion.get(verdict?.topic);
    if (verdict?.verdict === 'new') addNew(answer, verdict);
    else if (learning && verdict.verdict !== 'owned') onRecord(answer, verdict, learning);
  }
  const lines = [...fresh].map(([question, each]) => `${question}: ${withState(each.value, each.state)}`);
  if (lines.length) changes.push(after ? {op: 'insert', after, lines} : {op: 'section', heading: HEADING, lines});
  counts.added += lines.length;
  return {changes, evidence, proposals, counts, unplaced};
}

// One check at a time per install: two at once read the same page, and each wrote its own record of one topic.
const running = new WeakMap();

/**
 * Learns from one form's answers. answers [{label, value, state}]; client: the AI engine (lib/ai/index.js client); owned: the labels answered elsewhere
 * (Your details facts and STRATEGY_OWNED); job {company, place}; propose: the meanings pack's proposal channel ({key, phrase}); url: the form's job. No client: nothing is
 * learned (not judged = not read on a guess). wait: what the person typed is kept (lib/waiting-answers.js) until it is placed; contest: see plan.
 * -> {counts, evidence, judged (the labels the AI judged), unplaced, owned [{label, value, fact}] typed answers to a fact kept elsewhere, waiting (how many typed ones wait), usage} or null when nothing was asked.
 */
export const learn = (storage, given) => inTurn(storage, () => learnNow(storage, given));

/**
 * Checks answers the drawer wrote while the AI was busy ([{label, value}], lib/waiting-answers.js `written`). One the AI calls the same as another record leaves the page, that record answers for it;
 * any other verdict leaves the person's line as it is, and so does a line they changed since. -> evidence [{label, topic}].
 */
export const tidy = (storage, given) => inTurn(storage, () => tidyNow(storage, given));

async function tidyNow(storage, {answers, client, owned = [], fetcher}) {
  const page = openStore(storage, {fetcher}).page('answers'), outline = await page.outline(), records = learningsOf(outline);
  const lineOf = each => records.find(one => one.item.kind === 'line' && !one.item.state && keyOf(one.question) === keyOf(each.label) && sameWords(one.answer, each.value));
  const mine = new Map(answers.map(each => [each, lineOf(each)])), there = answers.filter(each => mine.get(each)), lines = new Set(mine.values());
  const others = records.filter(each => !lines.has(each) && each.answer && each.item.state !== 'conflict');
  const verdicts = there.length ? await judge(client, {answers: there, learnings: others, owned: [...new Set([...owned, ...STRATEGY_OWNED])]}) : new Map();
  const repeats = there.filter(each => verdicts.get(each.label)?.verdict === 'same');
  const {changes, evidence} = plan(repeats.map(each => ({...each, state: ''})), others, verdicts);
  const gone = repeats.map(each => ({op: 'remove', id: mine.get(each).item.id, was: mine.get(each).item.was ?? mine.get(each).item.text}));
  if (gone.length) await applyEdits(page, outline, [...changes, ...gone]);
  waiting.settle(storage, {placed: answers.filter(each => !mine.get(each) || verdicts.has(each.label)), silent: there.filter(each => !verdicts.has(each.label))});
  log('learnings', `checked ${there.length} answer(s) saved while the AI was busy: ${gone.length} repeated a record and left`, {verdicts: [...verdicts.values()].map(each => each.verdict)});
  return evidence;
}

function inTurn(storage, work) {
  const next = (running.get(storage) || Promise.resolve()).then(work);
  running.set(storage, next.catch(() => {}));
  return next;
}

// Adds one call's result to the whole. A write the page refused taught nothing yet, so it is not counted.
function addTo(all, done) {
  if (!done.missing) for (const name of Object.keys(all.counts)) all.counts[name] += done.counts[name];
  for (const name of ['evidence', 'judged', 'unplaced', 'owned']) all[name].push(...done[name]);
  all.usage = done.usage;
}

// The answers of one form worth learning from, one per question: no human challenge, no field id, no heading.
function wantedOf(answers) {
  // Why (QA N05): a fill trace can include a human challenge, which belongs in the form only.
  const given = (answers || []).filter(each => !isSecretQuestion(each.label))
    .map(each => ({label: clean(each.label).replace(/[\s*:]+$/, ''), value: clean(each.value), state: each.state || ''}));
  // Why (3 Nov 2026, owner: "Saved: Summary"): a value that is its own label or another field's label is a heading, never an answer to learn.
  const wanted = [...new Map(given.filter(each => each.label.length > 1 && each.value && each.value.length <= MAX_ANSWER && !looksLikeFieldId(each.label)
    && !labelAsValue(each.label, each.value, given.map(other => other.label))).map(each => [each.label, each])).values()];
  return wanted;
}

async function learnNow(storage, {answers, client, owned = [], job = {}, fetcher, propose = () => {}, url = '', wait = true, contest = true}) {
  const wanted = wantedOf(answers);
  if (!client || !wanted.length) {   // never silent: a fill that taught nothing says why (A254: 133 calls, no line)
    log('learnings', `nothing learned: ${wanted.length ? 'no AI is set up' : 'no answers to learn from'}`, {answers: (answers || []).length});
    return null;
  }
  const typed = wait ? wanted.filter(each => !each.state) : [];
  waiting.keep(storage, typed, {url});   // before the call: a busy AI, a store that is away or a closed app loses no word of theirs
  const all = {counts: {same: 0, extended: 0, conflicts: 0, added: 0}, evidence: [], judged: [], unplaced: [], owned: [], waiting: 0, usage: null}, lists = [...new Set([...owned, ...STRATEGY_OWNED])];
  let settled = 0;
  for (let at = 0; at < wanted.length; at += MAX_ITEMS) {
    const some = wanted.slice(at, at + MAX_ITEMS);
    let done;
    try { done = await placeSome(storage, some, {client, owned: lists, job, fetcher, propose, contest}); } catch (error) {
      if (!typed.length) throw error;
      log('learnings', 'the check did not run; what was typed waits', {error: String(error?.message || error).slice(0, 200), waiting: typed.length});
      if (error?.judged) waiting.settle(storage, {silent: some.filter(each => typed.includes(each))});   // the AI answered, only the write failed: a try; a busy AI is none
      break;
    }
    addTo(all, done);
    const mine = some.filter(each => typed.includes(each));
    // Why (review of #5306): an answer judged but not written (the page changed meanwhile) counts as a try too, else it was asked about every half hour for ever, on the person's AI credit.
    const placed = done.missing ? [] : mine.filter(each => done.judged.includes(each.label));
    waiting.settle(storage, {placed, silent: mine.filter(each => !placed.includes(each))});
    settled += placed.length;
  }
  all.waiting = typed.length - settled;
  return all;
}

// One call's worth of answers: judged against the page as it is now, then written.
async function placeSome(storage, wanted, {client, owned, job, fetcher, propose, contest}) {
  const page = openStore(storage, {fetcher}).page('answers'), outline = await page.outline(), learnings = learningsOf(outline);
  const verdicts = await judge(client, {answers: wanted, learnings, owned, job});
  // Why (Gitar on #2330): sections() drops a heading with no lines, so an emptied "Learned from forms" is found as a block and reused, never written twice.
  const heading = sections(outline).find(section => section.title === HEADING)
    || (block => (block ? {after: block.id} : null))(outline.find(block => /^heading_/.test(block.type) && clean(block.text) === HEADING));
  const {changes, evidence, proposals, counts, unplaced} = plan(wanted, learnings, verdicts, {after: heading?.after || null, contest});
  const {missing} = changes.length ? await applyEdits(page, outline, changes).catch(error => { throw Object.assign(error, {judged: true}); }) : {missing: []};
  if (proposals.length) propose(proposals);
  // Decisions, not content: counts and verdict names, never a question or an answer (lib/log.js).
  log('learnings', `judged ${verdicts.size} of ${wanted.length} answer(s): ${counts.added} learned, ${counts.extended} widened, ${counts.conflicts} with two answers, ${counts.same} confirmed again, ${unplaced.length} left a surer record alone`,
    {verdicts: [...verdicts.values()].map(each => each.verdict), missing: missing.length});
  const elsewhere = wanted.filter(each => !each.state && verdicts.get(each.label)?.verdict === 'owned' && verdicts.get(each.label).topic).map(({label, value}) => ({label, value, fact: verdicts.get(label).topic}));
  return {counts, evidence, judged: [...verdicts.keys()], unplaced, owned: elsewhere, missing: missing.length, usage: verdicts.usage || null};
}
