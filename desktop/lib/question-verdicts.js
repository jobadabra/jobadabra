// The AI's verdict per question, kept on this Mac so a question is never asked twice (settings.questionVerdicts, keyed by the question's normalized words),
// what every list shows reads through renderer/question-filter.js: the two drawers and the saved answers that are no learning (lib/question-lists.js openShown),
// and the session's "what Claude needs". Guarded by test/guards/rules/question-lists.test.js and test/unit/main/question-queues.test.js.
import {wholeOf} from '../renderer/full-question.js';
import {createHash} from 'node:crypto';
import {classify, CONSENT_RULE_AT, SENSITIVE_RULE_AT} from './question-reuse.js';
import {keyOf, looksLikeFieldId} from '../renderer/question-filter.js';
import {log} from './log.js';

const MAX = 600;
const VERSION = 9;   // 2: covered_by also by deduction (a saved permit settles "need sponsorship?"), with the saved answer it came from; 3: a topic (seen twice); 4: a fact of Your details
// 5: Why (28 Oct 2026, owner: "Yes, re-judge once"): how they heard and worked here before are one job's (lib/question-reuse.js), judged again once per install
// 6: right to work and sponsorship from Nationality and the zones (#2322)
// 7: Why (PR D1a, owner 28 Oct 2026): sensitive (EEO, disability, criminal record) per question, so lib/about-you.js keeps it from every reader; judged again once
// 8: Why (14 Nov 2026, owner): person_only (an own-words consent or in-person question only the person can answer), so readiness lists it; judged again once
// 9: Why (A76, owner, 21 Dec 2026: "Yes, build it"): worked here before is no longer one job's (#4860), but verdicts kept from before still said so; judged again once
export const cached = storage => storage.settings().questionVerdicts || {};

/** The person's saved Only this job preference on a cache entry, independent of the classifier's verdict. */
export const isJobOnly = entry => entry?.onlyJob === true;

/** A verdict given before the rules last changed (VERSION): ensure() judges such a one again. */
export const isOld = entry => Boolean(entry) && entry.v !== VERSION;

/** A right-to-work verdict that does not say which country the question is about (lib/work-check.js needs it). */
export const lacksCountry = entry => Boolean(entry?.asks) && typeof entry.country !== 'string';

// Why (13 Dec 2026): the panel's Remember switch asks with neither, and a failed read gave an empty list: every kept verdict then looked outdated, was asked again WITHOUT the details, and the next check asked them all once more.
// So a caller that cannot say (null) judges new labels only, and never makes a kept verdict old. Invariant: pass [] only when there really are none.
const sigOf = facts => facts.map(fact => fact.label).sort().join('|');
// The saved answers a verdict was judged against, in a few characters.
const answersSig = answered => createHash('sha256').update(answered.map(a => keyOf(a.question)).sort().join('|')).digest('hex').slice(0, 12);
const AGAIN_FOR_ANSWERS = 20;   // open questions asked again in one call because an answer was added (2 groups of the AI); the rest at the next
/**
 * Classifies the labels with no verdict yet, or one that may have changed (small calls), keeps the verdicts in the settings and returns {verdicts: the whole map, usage, failed}. ai: {client, apiKey} (none: nothing new).
 * facts: [{label, value}] of Your details (lib/base-facts.js); a label that means one is answered from there (verdict "details"), never asked. answered: the saved answers (answeredOf). null for either: not read.
 * marketScope: refresh older reusable verdicts for the labels being confirmed in the app.
 * A group the AI could not answer leaves its labels unjudged and comes back as `failed`; it throws only when no group was answered.
 */
export async function ensure(storage, labels, {answered: answersNow = null, facts: factsNow = null, company = '', host = '', ai = {}, marketScope = false, full = null} = {}) {
  const answered = answersNow || [], facts = factsNow || [], answersAt = answersNow ? answersSig(answersNow) : undefined;
  const known = cached(storage), now = new Map(answered.map(a => [a.question, a.answer])), sig = sigOf(facts), have = new Set(facts.map(fact => fact.label));
  const values = new Map(facts.map(fact => [fact.label, String(fact.value ?? '')]));
  // Why (28 Oct 2026, #2322 review): an eligibility answer is read from its row's status, so a changed row judges it again.
  const moved = entry => { const on = entry.row || entry.fact; return Boolean(entry.asks) && values.get(on) !== (entry.from || values.get(on)); };
  // judged again: never judged, judged before answers could be deduced (no v: once), the saved answer its proposal came from changed (or is gone),
  // its Your details fact was emptied, or a fact was added since it was judged (a question kept as asked may now be answered from there)
  const missingScope = entry => marketScope && ['reusable', 'details'].includes(entry.reuse) && !isJobOnly(entry) && typeof entry.marketPay !== 'boolean';
  // Why (21 Dec 2026, Codex review on #5108; 23 Dec 2026, owner "All, never ask"): a verdict kept from before its rule changed is judged once more: a right-to-work one that says no country, a consent one judged when certifications and agreements were still the person's (consentRule).
  const stale = entry => entry && (entry.v !== VERSION || lacksCountry(entry) || (entry.reuse === 'consent' && entry.consentRule !== CONSENT_RULE_AT) || missingScope(entry) || (answersNow && entry.covered_by && now.get(entry.covered_by) !== entry.from)
    || (factsNow && (moved(entry) || (entry.reuse === 'details' ? !have.has(entry.fact) : (entry.sig || '') !== sig))));
  // A question still open when it was judged may be what the person just answered in other words (13 Dec 2026: "Notice period" saved, "When can you start?" stayed open on every other form).
  // No signature (kept by an older version, or judged with the answers unread) counts as changed: asked once more, within the same limit.
  const mayBeAnswered = entry => answersNow && entry.answers !== answersAt && entry.reuse === 'reusable' && !entry.covered_by && !isJobOnly(entry);
  const real = [...new Set(labels.filter(label => label && !looksLikeFieldId(label)))], isNew = label => !known[keyOf(label)] || stale(known[keyOf(label)]);
  const fresh = [...real.filter(isNew), ...real.filter(label => !isNew(label) && mayBeAnswered(known[keyOf(label)])).slice(0, AGAIN_FOR_ANSWERS)];
  if (!fresh.length || !(ai.client || ai.apiKey)) return {verdicts: known, usage: null};
  // The AI reads each question whole when the read brought it (A114); the verdict is kept under the label asked.
  const keyFor = new Map(fresh.map(label => [wholeOf(full, label), label]));
  const found = await classify({labels: [...keyFor.keys()], answered, facts, company, host, apiKey: ai.apiKey, client: ai.client});
  const next = {...cached(storage)};
  for (const [whole, verdict] of found) { const label = keyFor.get(whole) ?? whole; next[keyOf(label)] = {...next[keyOf(label)], ...verdict, v: VERSION, sensitiveRule: SENSITIVE_RULE_AT, sig: factsNow ? sig : 'not read', answers: answersAt, question: label, asked: next[keyOf(label)]?.asked || 0, at: new Date().toISOString().slice(0, 10)}; }
  const keys = Object.keys(next);
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX))) delete next[key];
  storage.saveSettings({questionVerdicts: next});
  return {verdicts: next, usage: found.usage || null, failed: found.failed || null};   // failed: the first group the AI could not answer; its questions stay unjudged
}

/** Whether an answer counts as sensitive for our servers: judged sensitive, not judged, or judged before today's list of sensitive details. */
export const sensitiveForStore = entry => entry?.sensitive !== false || entry.sensitiveRule !== SENSITIVE_RULE_AT;

/**
 * Judges once more the answers kept as "not sensitive" under an older list, and changes only that flag and its stamp. Why (owner, 31 Dec 2026): only for a person who agrees
 * to store their data on our servers, so the step that records that yes is the one caller; until it succeeds sensitiveForStore holds them back. -> {checked, left}
 */
export async function recheckSensitive(storage, {ai = {}} = {}) {
  const due = Object.entries(cached(storage)).filter(([, entry]) => entry.question && entry.sensitive === false && entry.sensitiveRule !== SENSITIVE_RULE_AT);
  if (!due.length || !(ai.client || ai.apiKey)) return {checked: 0, left: due.length};
  let found;
  try { found = await classify({labels: due.map(([, entry]) => entry.question), apiKey: ai.apiKey, client: ai.client}); }
  catch (error) { log('questions', 'sensitive recheck not done', {left: due.length, error: String(error.message).slice(0, 120)}); return {checked: 0, left: due.length}; }
  const next = {...cached(storage)};
  let checked = 0;
  for (const [key, entry] of due) {
    const verdict = found.get(entry.question);
    if (!verdict || !next[key]) continue;
    next[key] = {...next[key], sensitive: verdict.sensitive, sensitiveRule: SENSITIVE_RULE_AT};
    checked++;
  }
  storage.saveSettings({questionVerdicts: next});
  return {checked, left: due.length - checked};
}

// The questions the standard answers already answer ([{question, answer}]): what "covered" is judged against.
export async function answeredOf(storage, groups) {
  return (groups || []).flatMap(group => group.items).filter(item => !item.open && !item.guidance && item.answer).map(item => ({question: item.question, answer: item.answer}));
}

// The other employers that asked the same question before (its topic, else its words): [{label, company, url}], this employer's own jobs left out.
const sameEmployer = (job, {url = '', company = ''}) => (company && job.company ? job.company.toLowerCase() === company.toLowerCase() : job.url === url);
export function askedBefore(verdicts, label, {url = '', company = ''} = {}) {
  const key = keyOf(label), topic = verdicts[key]?.topic;
  return Object.entries(verdicts).filter(([each, entry]) => each === key || (topic && entry.topic === topic))
    .flatMap(([, entry]) => (entry.jobs || []).filter(job => !sameEmployer(job, {url, company})).map(job => ({label: entry.question || '', ...job})));
}

// A fill's candidates (owner, 17 Oct 2026, "Seen twice, auto"): reusable, not covered by an answer, and asked by ANOTHER employer before. The first
// sighting stays with its job (its drawer); the second is kept: the Set of labels, .from: label -> the earlier wordings (their typed answer is reused).
export async function judge(storage, labels, options = {}) {
  const {verdicts} = await ensure(storage, labels, options);
  const again = labels.map(label => ({label, v: verdicts[keyOf(label)]})).filter(({v}) => v?.reuse === 'reusable' && !v.covered_by && !isJobOnly(v))
    .map(each => ({...each, before: askedBefore(verdicts, each.label, options)})).filter(({before}) => before.length);
  // Why (owner, 23 Dec 2026: "ask the user only when we need his input"): one a saved source answers (lib/ask-sources.js) is no question, so it is not kept as one.
  const had = again.length && options.sourceHas ? await options.sourceHas(again.map(({label}) => label)) : new Set();
  const keep = new Set(), from = new Map(), next = {...cached(storage)};
  for (const {label, v, before} of again.filter(each => !had.has(each.label))) {
    keep.add(label);
    from.set(label, [...new Set(before.map(job => job.label).filter(Boolean))]);
    next[keyOf(label)] = {...v, promoted: {url: options.url || '', company: options.company || '', at: new Date().toISOString().slice(0, 10)}};
  }
  if (keep.size) storage.saveSettings({questionVerdicts: next});
  keep.from = from;
  return keep;
}

// Why (PR B2, owner 28 Oct 2026: evidence "by meaning"): the learning each form label fed (lib/learnings.js), kept with the label's verdict and the job that
// asked it, so What we learned finds a learning's Form fills by their labels when it draws (the Form fills log keeps labels only, never answers).
// pairs [{label, topic}]: topic = the learning's question on the answers page. `fills`, not `jobs`: jobs are the forms a question blocked ("seen twice").
export function noteLearned(storage, pairs, {url = '', company = ''} = {}) {
  if (!pairs?.length) return;
  const next = {...cached(storage)};
  for (const {label, topic} of pairs) {
    const key = keyOf(label), entry = next[key] || {question: label, asked: 0};
    const fills = (entry.fills || []).filter(fill => fill.url !== url);
    next[key] = {...entry, learned: topic, fills: url ? [...fills, {url, company, at: new Date().toISOString().slice(0, 10)}].slice(-10) : fills};
  }
  const keys = Object.keys(next);
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX))) delete next[key];
  storage.saveSettings({questionVerdicts: next});
}

/** Notes that `question` is one more way forms ask for the fact `fact` of Your details (its line's label; lib/answer-home.js). The answer lives on the fact's own line.
 * agrees: [the fact's value, this wording's own value] when it has a line of its own and the AI called the two the same, so the person is not asked to choose between them (renderer/fact-group.js). */
export function noteJoined(storage, question, fact, agrees = null) {
  const next = {...cached(storage)}, key = keyOf(question);
  next[key] = {question, asked: 0, ...next[key], joined: fact, agrees};
  const keys = Object.keys(next);
  for (const each of keys.slice(0, Math.max(0, keys.length - MAX))) delete next[each];
  storage.saveSettings({questionVerdicts: next});
}
/** Pure: the other wordings noted for the fact `fact`, as the forms wrote them. */
export const joinedTo = (verdicts, fact) => Object.values(verdicts).filter(entry => entry.joined && keyOf(entry.joined) === keyOf(fact)).map(entry => entry.question);

// The record a form's label was guessed for (`guessed`), never `learned`: that one says the label is answered (lib/questions.js), and a guess answers nothing until the person confirms it.
export function noteGuessed(storage, pairs) {
  if (!pairs?.length) return;
  const next = {...cached(storage)};
  for (const {label, topic} of pairs) next[keyOf(label)] = {question: label, asked: 0, ...next[keyOf(label)], guessed: topic};
  storage.saveSettings({questionVerdicts: next});
}

/**
 * Why (PR C, owner 28 Oct 2026: Remember on by default): an answer the person typed with Remember switched off stays with its job. Kept per label as
 * `jobOnly` [{url, at}]; What we learned never reads it. Labels only, never the answer.
 */
export function noteJobOnly(storage, labels, {url = ''} = {}) {
  if (!labels?.length) return;
  const next = {...cached(storage)};
  for (const label of labels) {
    const key = keyOf(label), entry = next[key] || {question: label, asked: 0};
    next[key] = {...entry, jobOnly: [...(entry.jobOnly || []).filter(each => each.url !== url), {url, at: new Date().toISOString().slice(0, 10)}].slice(-10)};
  }
  storage.saveSettings({questionVerdicts: next});
}

// "Only this job" (the Undo of a remembered question): never kept as a standard answer again.
export function onlyThisJob(storage, question) {
  const known = cached(storage), entry = known[keyOf(question)];
  if (!entry) return false;
  const {promoted, ...rest} = entry;
  storage.saveSettings({questionVerdicts: {...known, [keyOf(question)]: {...rest, onlyJob: true}}});
  return Boolean(promoted);
}

// A fill met these questions again: how many forms asked each, that a required one blocked the fill, and which job asked (a one-job question shows in that job's drawer).
export function record(storage, labels, {url = '', company = ''} = {}) {
  const known = cached(storage), next = {...known};
  let changed = false;
  for (const label of labels) {
    const entry = next[keyOf(label)];
    if (!entry) continue;
    const jobs = (entry.jobs || []).filter(job => job.url !== url);
    // Why (23 Dec 2026): a saved line was handed to this fill (lib/ask-sources.js) and the field stayed empty all the same: from now on the person is asked.
    const missed = entry.sourceHad && entry.sourceHad.url !== url ? {sourceMissed: true} : {};
    next[keyOf(label)] = {...entry, ...missed, question: entry.question || label, asked: (entry.asked || 0) + 1, blocked: true, jobs: url ? [...jobs, {url, company}].slice(-5) : jobs};
    changed = true;
  }
  if (changed) storage.saveSettings({questionVerdicts: next});
}

// This job's questions for its drawer ([{question, state}]): 'one_job' (only this job asks it), 'once' (reusable, asked by one employer so far: kept
// with the job until a second asks), 'remembered' (this job was the second: it became a standard answer; Undo = only this job).
export function forJob(storage, url) {
  const stateOf = entry => (entry.reuse === 'one_job' ? 'one_job' : entry.reuse !== 'reusable' || entry.covered_by ? ''
    : entry.promoted?.url === url ? 'remembered' : entry.promoted ? '' : 'once');
  return Object.values(cached(storage)).filter(entry => entry.question && (entry.jobs || []).some(job => job.url === url) || entry.promoted?.url === url)
    .map(entry => ({question: entry.question || '', state: stateOf(entry)})).filter(entry => entry.question && entry.state);
}
