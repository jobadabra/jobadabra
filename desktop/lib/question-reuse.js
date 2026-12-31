// What the AI judges about the questions a form asked: reusable across jobs or one job's, and whether the applicant's standard answers already cover it
// (owner, 17 Oct 2026: "text-3219", "Colonist Profile", one-off essays and "earliest start date" filled Needs review / Answer once). The fixed answer is
// validated here: an unknown label, an unclear verdict or a covered_by that is not one of the given answers keeps nothing. Guarded by test/unit/main/question-reuse.test.js.
import {anthropicApi} from './ai/anthropic-api.js';
import {keyOf, looksLikeFieldId} from '../renderer/question-filter.js';
import {splitPermit} from '../renderer/question-values.js';
import {NATIONALITY, ZONES, eligibilityOf, rowFor, settles} from '../renderer/work-eligibility.js';

export {looksLikeFieldId};
export const MODEL = 'claude-haiku-5-5';
// A topic as kept: a few lowercase words (the same question on two forms, in any wording, gets the same ones: "seen twice", lib/question-verdicts.js).
export const topicOf = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 5).join(' ');
export const VERDICTS = ['reusable', 'one_job', 'consent'];
export const ASKS = ['work_right', 'sponsorship'];
// A label that means a fact of Your details is answered from there and never asked (owner, 17 Oct 2026): its verdict is "details", with the fact's label.
export const DETAILS = 'details';
// Why (13 Dec 2026, two live checks of 10 jobs): 25 was measured when a verdict had 5 short parts. It has 10 now and repeats the question, so 25 no longer fit max_tokens 2000: Free AI's reply was cut each time
// (6 paid replies, 4.5 minutes, nothing kept) and no form was ever matched. 20 questions took 43 s in one reply; 10 leave room for long questions.
const CHUNK = 10, AT_ONCE = 3;   // labels per call, calls at the same time

const SCHEMA = {type: 'object', additionalProperties: false, required: ['verdicts'], properties: {verdicts: {type: 'array', items: {type: 'object', additionalProperties: false,
  required: ['label', 'verdict', 'covered_by', 'value', 'topic', 'fact', 'asks', 'country', 'sensitive', 'person_only', 'market_pay', 'ordinary_consent'], properties: {label: {type: 'string'}, verdict: {type: 'string', enum: VERDICTS}, covered_by: {type: 'string'}, value: {type: 'string'},
  topic: {type: 'string'}, fact: {type: 'string'}, asks: {type: 'string', enum: ['', ...ASKS]}, country: {type: 'string'}, sensitive: {type: 'boolean'}, person_only: {type: 'boolean'}, market_pay: {type: 'boolean'}, ordinary_consent: {type: 'boolean'}}}}}};
// Why (#4891): `pay amount, range, or expectation for this role or market` — a confirmed form edit must keep market-specific pay in its application.
const INSTRUCTIONS = `A job-application form asked these questions. For each decide its verdict:
- "reusable": a fact about the applicant or a stable stance they will want to give again on OTHER employers' forms (notice period, visa, salary, willingness to relocate, a degree).
- "one_job": it belongs to this one job or employer, even when it does not name it (it names the company or its product, asks why this company, how they heard about this job or employer, whether they applied to this employer before, which of its offices or teams, a motivation or essay written for this role, a trivia or skill test).
  Whether they worked for this employer before is "reusable" (topic "worked for employer before"): its usual "no" says the applicant's listed employment history is complete, a fact for any other employer; the learnings keep a "yes" to this one employer (owner, 18 Dec 2026).
- "consent": a consent, agreement, or acknowledgment checkbox or statement.
And ordinary_consent: true for a consent the saved setting accepts: application terms, a privacy or data-processing notice, keeping the applicant's data (also for future roles), the recording of interviews, contact about roles at this employer, a certification that the application is true, complete or withholds nothing, an acknowledgement of a notice or policy, an agreement such as arbitration. False for a signature or date of signing, a statement of a fact about the applicant (their right to work, a licence, a public office, a conflict of interest, whether they used AI), sharing with other companies, and marketing. False when unsure or when the wording mixes two kinds. This is only a readiness prediction.
Then covered_by: when one of the applicant's saved answers already settles it, the EXACT saved question (a differently worded notice-period question is covered by the notice period answer; "Do you need visa sponsorship?" by a saved work permit); otherwise "".
And value: the answer to THIS question that saved answer gives: "" when the saved answer answers it as it is; otherwise the short answer it implies (a permanent permit -> "No" to needing sponsorship). Only when it follows for sure: otherwise covered_by "" and value "".
And topic: 2-4 lowercase English words naming what it asks, the SAME words for the same question however it is worded or in whatever language ("notice period", "visa sponsorship"). Always name an expected or requested pay amount "salary expectation", whatever its market, currency or period.
And fact: when the question asks for one of the applicant's facts listed in <facts> (street, postal code, name, salutation, notice period, a work permit... in any language and however it is worded), the EXACT fact label from <facts>; otherwise "". A question about something else, or about a fact that is not listed, is "".
And asks: "work_right" when it asks whether the applicant may work somewhere (authorised, eligible, has the right to work), "sponsorship" when it asks whether they need visa sponsorship (now or in the future), else "". And country: for those, the ISO 3166 alpha-2 code of the country it names (a city or region counts for its country), "" when it names none (the job's own location).
And sensitive: true when it asks for a protected or private trait of the applicant themselves, which they share only in that form's own field: equal-opportunity or demographic data (gender, ethnicity, race, sexual orientation, age, veteran status), religion or philosophical beliefs, political opinions, trade-union membership, sex life, genetic or biometric data, a disability or health condition, a criminal record; else false. A consent to a background check, a driving licence or a work permit is not sensitive. A question about their work, studies, experience or employers that only mentions such a subject (negotiating with trade unions, working in sexual health or genetics, a faith-based employer) is not sensitive, and neither is whether they worked for or applied to an employer before. Sensitive never changes the verdict: a sensitive question the applicant answers the same way on every form stays "reusable".
And person_only: true when only the applicant can give it, in their own words or in person, and no saved answer or drafted text could stand in: a statement of a fact about themselves they must confirm ("I confirm I did not use AI to write this", "I am not a public official"), a signature, or a question about being there in person (an interview on a given day). An agreement to terms, a privacy notice or arbitration, or a certification that the application is true and complete, is not person_only, and neither is an essay or a "why this company" the app drafts; else false. Person_only never changes the verdict.
And market_pay: true when it asks for a pay amount, range, or expectation for this role or market, in any currency or period; else false.
Answer every label exactly as given; when unsure answer "one_job", "" and "", and sensitive true.`;

// labels, answered: [{question, answer}] -> Map(label -> {reuse, covered_by (an exact answered question or ''), proposal (the deduced answer, else the saved one),
// from (the saved answer it was deduced from: a changed one is judged again)}); a label the AI left out or mangled is absent.
export async function classify({labels, answered = [], facts = [], company = '', host = '', apiKey = '', client = null}) {
  const out = new Map();
  if (!labels.length) return out;
  const ai = client || (apiKey ? anthropicApi(apiKey) : null);
  if (!ai) return out;
  out.usage = {};
  // Why (28 Oct and 13 Dec 2026): a reply longer than max_tokens is cut and lost, so each call asks at most CHUNK questions (measured above); AT_ONCE calls together keep a big check short.
  const groups = Array.from({length: Math.ceil(labels.length / CHUNK)}, (_, i) => labels.slice(i * CHUNK, (i + 1) * CHUNK)), parts = [];
  let next = 0;
  const worker = async () => { for (let i = next++; i < groups.length; i = next++) parts[i] = await classifyChunk(ai, {labels: groups[i], answered, facts, company, host}).catch(error => ({error})); };
  await Promise.all(Array.from({length: AT_ONCE}, worker));
  // Why (13 Dec 2026): a group the AI could not answer lost the verdicts of every other group, paid for already. Its own questions stay unjudged (asked again next time); only when no group was answered is it an error.
  out.failed = parts.find(part => part.error)?.error || null;
  if (parts.every(part => part.error)) throw out.failed;
  for (const part of parts.filter(each => !each.error)) {
    for (const [label, verdict] of part) out.set(label, verdict);
    for (const [name, value] of Object.entries(part.usage || {})) if (typeof value === 'number') out.usage[name] = (out.usage[name] || 0) + value;
  }
  return out;
}

// One call for at most CHUNK labels; a reply cut at max_tokens (or not JSON) judges none of them: they stay unjudged and are asked again on the next read.
async function classifyChunk(ai, {labels, answered, facts, company, host}) {
  const out = new Map();
  const response = await ai.messages.create({
    model: MODEL, max_tokens: 2000 + labels.reduce((more, label) => more + Math.max(0, Math.ceil((label.length - 120) / 3)), 0), system: INSTRUCTIONS,   // the reply repeats each question (A114)
    messages: [{role: 'user', content: `<employer>${company}</employer>\n<site>${host}</site>\n<saved_answers>\n${JSON.stringify(answered.map(a => ({question: a.question, answer: String(a.answer || '').slice(0, 300)}))).slice(0, 12000)}\n</saved_answers>\n<facts>\n${JSON.stringify(facts.map(fact => fact.label))}\n</facts>\n<questions>\n${JSON.stringify(labels)}\n</questions>`}],
    output_config: {format: {type: 'json_schema', schema: SCHEMA}, effort: 'low'},
  }, {headers: {'x-jp-action': 'reuse_verdict'}});
  out.usage = response.usage || {};
  const text = response.content?.find(block => block.type === 'text')?.text || '{"verdicts":[]}';
  let verdicts = [];
  try { verdicts = response.stop_reason === 'max_tokens' ? [] : JSON.parse(text).verdicts || []; } catch { verdicts = []; }
  const byQuestion = new Map(answered.map(a => [a.question, a.answer])), known = new Set(facts.map(fact => fact.label));
  const flags = new Map();   // joined to each verdict after the loop
  for (const item of verdicts) {
    const {label, verdict, covered_by: covered, value = '', topic = '', fact = '', asks = '', country = ''} = item;
    flags.set(label, reuseFlags(item));
    if (!labels.includes(label) || !VERDICTS.includes(verdict)) continue;
    const eligible = ASKS.includes(asks) && verdict !== 'consent' ? fromEligibility(asks, country, facts) : null;
    // Why (28 Oct 2026, Gitar on #2322): a country no saved zone or nationality covers keeps the question asked; the generic fact path below would hide it
    // and fill it from a row that does not answer it. The row and its value are kept, so an answer added later judges it again (lib/question-verdicts.js).
    if (eligible?.asked) { out.set(label, {reuse: verdict, covered_by: '', proposal: '', from: eligible.from, topic: topicOf(topic), fact: '', asks, row: eligible.row}); continue; }
    if (eligible) { out.set(label, {reuse: DETAILS, covered_by: '', proposal: eligible.value, from: eligible.from, topic: topicOf(topic), fact: eligible.fact, asks, row: ''}); continue; }   // Why (#2322 review): '' drops an asked verdict's row in ensure's merge
    const answer = byQuestion.get(covered) || '', own = known.has(fact) && verdict !== 'consent' ? fact : '';   // a fact the AI invented keeps nothing
    out.set(label, {reuse: own ? DETAILS : verdict, covered_by: answer ? covered : '', proposal: answer ? String(value).trim() || answer : '', from: answer, topic: topicOf(topic), fact: own});
  }
  for (const [label, verdict] of out) Object.assign(verdict, flags.get(label));
  return out;
}

// Which list of sensitive details a verdict was judged by. 2: the owner's full list (31 Dec 2026) added religion, philosophical beliefs, political opinions, trade unions, sex life, genetic
// and biometric data. Not a VERSION: nothing is asked again for it (owner: judged again only for who agrees to store their data on our servers, lib/question-verdicts.js).
export const SENSITIVE_RULE_AT = 2;
// Which rule a consent was judged by. 2: certifications and agreements such as arbitration too (owner, 23 Dec 2026, "All, never ask"); a consent judged by an older one is judged again, once (lib/question-verdicts.js).
export const CONSENT_RULE_AT = 2;
const reuseFlags = ({sensitive, person_only: personOnly, market_pay: marketPay, verdict, ordinary_consent: ordinaryConsent, asks, country}) => ({
  ...(ASKS.includes(asks) ? {country: String(country || '').trim().toUpperCase()} : {}),   // the country a right-to-work question names, '' for the job's own (lib/work-check.js; owner, 21 Dec 2026)
  // Why (PR D1a, 28 Oct 2026, owner): About you lets sensitive answers reach only their own form field. Require an explicit false before allowing other readers.
  sensitive: sensitive !== false,
  // Why (#4364, 14 Nov 2026, owner): readiness lists an answer as personal only when the classifier explicitly marks it for the applicant.
  person_only: personOnly === true,
  ...(verdict === 'consent' ? {ordinaryConsent: ordinaryConsent === true && personOnly === false && sensitive === false, consentRule: CONSENT_RULE_AT} : {}),
  ...(typeof marketPay === 'boolean' ? {marketPay} : {}),
});

// Why (28 Oct 2026, owner, #2322): "authorised to work in X?", "eligible in the location you apply for?" and "need sponsorship?" are answered from Nationality and
// the zones. The AI says only what the question asks and which country (any language); the code finds the row that covers that country and reads the answer
// from its fixed status (renderer/work-eligibility.js settles). No country named: answered per job from the same rows. -> {fact, value, from}; {asked: true, row,
// from} (row: the zone that covers the country, else Nationality) when Nationality or a zone is saved but settles nothing for that country; null when neither is saved (an older line may still answer it).
function fromEligibility(asks, country, facts) {
  const {nationality, rows} = eligibilityOf(facts), code = String(country || '').trim().toUpperCase();
  if (!nationality && !rows.length) return null;
  if (!code) return {fact: nationality ? NATIONALITY : rows[0].label, value: '', from: ''};
  if (!/^[A-Z]{2}$/.test(code)) return {asked: true, row: '', from: ''};
  // A row with no status (an older "allowed, B permit") answers nothing, so the nationality may (#2322 review).
  const row = rowFor(code, facts.filter(fact => fact.kind !== 'per_country' || splitPermit(fact.value).status)), value = row ? settles(splitPermit(row.value), asks) : '';
  const from = row ? String(facts.find(fact => fact.label === row.label)?.value ?? row.value) : '';   // the saved line, to see it change
  if (value) return {fact: row.label, value, from};
  // Why (28 Oct 2026, #2322 + Gitar): asked, it keeps the one line that could answer it (the zone that covers the country, else Nationality: a country in
  // no zone is answered only by a citizenship of it) and that line's value now, so a change there judges it again.
  const on = ZONES.find(each => each.codes.includes(code))?.label || NATIONALITY;
  return {asked: true, row: on, from: String(facts.find(fact => fact.label === on)?.value ?? '')};
}

// The older shape the fill-time collect uses: the Set of labels worth saving (reusable and not already covered).
export async function reusable(options) {
  const verdicts = await classify(options);
  return new Set([...verdicts].filter(([, v]) => v.reuse === 'reusable' && !v.covered_by).map(([label]) => label));
}
export {keyOf};
