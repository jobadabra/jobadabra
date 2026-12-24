// What you answered yourself in a form: the extension reads the fields YOU changed at the Submit press (extension/review.js)
// and sends them here, so no form asks the same thing twice.
//   - a personal fact (street, postal code, place of origin, date of birth) -> Your details (the Notion Profile), only
//     when that detail is still empty, so a value you already keep is never overwritten;
//   - anything else short -> a "Question: answer" line of What we learned (the answers page, lib/questions.js remember), which every
//     later fill's AI reads (app-core/src/extension.js answerContext). Why (PR B1, owner 28 Oct 2026 "Retire now, no replay"): the 🧠 Form
//     knowledge notes it wrote before are retired; old ones stay in the store, unread.
// Nothing leaves your store. You can read, fix or delete every line there.
import {asksQuestion} from './label-shape.js';
import {aliasKey} from '../shared/alias-schema.js';
import * as sharedMeanings from './aliases.js';
import * as contactDetails from './contact.js';
import * as questions from './questions.js';
import {noteAnswered} from './answered-again.js';
import {learnedNow} from './learned-told.js';
import * as learnings from './learnings.js';
import {fillFacts} from './learn-later.js';
import * as verdicts from './question-verdicts.js';
import {isPermit} from './placeless-permits.js';
import {factsOf} from './base-facts.js';
import {client as engineClient} from './ai/index.js';
import {splitMark} from '../renderer/question-kind.js';
import {isSecretQuestion, keyOf} from '../renderer/question-filter.js';
import {labelAsValue} from '../renderer/question-sense.js';
import {openStore} from './store/index.js';
import {log} from './log.js';

const PERSONAL = [
  ['street', /^(street(\s*address)?|strasse|stra\u00dfe|rue|address(\s*line\s*1)?)$/i],
  ['postal_code', /\b(npa|postal\s*code|post\s*code|zip(\s*code)?|plz|code postal)\b/i],
  ['place_of_origin', /place\s*of\s*origin|heimatort|lieu d.origine/i],
  ['birth_date', /date\s*of\s*birth|birth\s*date|birthday|geburtsdatum|date de naissance|\bdob\b/i],
];
// Already filled from Your details on every form.
const KNOWN = /first\s*name|last\s*name|family\s*name|surname|e-?mail|phone|mobile|linked\s*in|github|website|^\s*(full\s*)?name\s*$/i;
const clean = text => String(text || '').replace(/\s*\*+\s*$/, '').replace(/[:"\n]+/g, ' ').replace(/\s+/g, ' ').trim();
// The label meanings shared by every install (the alias pack: "Rua", "Código postal" in any language, learned) first, then these words.
const PERSONAL_KEYS = PERSONAL.map(([key]) => key), CONTACT_KEYS = ['first_name', 'last_name', 'full_name', 'email', 'phone', 'linkedin', 'github', 'website'];
export const personalKey = (label, aliases = []) => (key => (PERSONAL_KEYS.includes(key) ? key : ''))(aliasKey(clean(label), aliases))
  || PERSONAL.find(([, pattern]) => pattern.test(clean(label)))?.[0] || '';
const known = (label, aliases = []) => (!asksQuestion(label) && KNOWN.test(label)) || CONTACT_KEYS.includes(aliasKey(label, aliases));

/**
 * Sorts what you typed: a personal fact for an empty detail, or an answer for What we learned.
 * items [{label, value, kind}]; answered: the answers page's lines, lower case ("driving license: b"). -> {details: {street: ...}, answers: [{label, value}]};
 * what is already known is left out. An item with remember false (the panel's Remember switched off) is kept nowhere (not in What we learned, not in Your details even for a personal detail): jobOnly [{label, value}].
 */
export function plan(items, {contact = {}, answered = new Set(), aliases = []} = {}) {
  const details = {}, fresh = [], jobOnly = [];
  const labels = (Array.isArray(items) ? items : []).map(item => clean(item?.label));
  for (const item of Array.isArray(items) ? items : []) {
    const label = clean(item?.label), value = clean(item?.value);
    if (label.length < 2 || !/[\p{L}\p{N}]/u.test(value) || value.length > 300 || isSecretQuestion(label) || known(label, aliases)) continue;
    if (labelAsValue(label, value, labels)) continue;   // Why (3 Nov 2026, owner): a field's own label (or another's) read as its answer ("Summary: Summary") is a heading, never learned
    if (item.remember === false) { jobOnly.push({label, value}); continue; }   // Why (PR C, owner 28 Oct 2026; Gitar on #2351): Remember off = this job only, a personal detail included
    const key = personalKey(label, aliases);
    if (key) { if (!contact[key]) details[key] = value; continue; }
    if (answered.has(`${label}: ${value}`.toLowerCase())) continue;
    fresh.push({label, value});
  }
  return {details, answers: fresh, jobOnly};
}

// client: the AI engine (default the user's, lib/ai/index.js); propose: the meanings pack's proposal channel (lib/server-hooks.js proposalReporter).
export async function save(storage, payload, {learned: tell = learnedNow, contactSaved = () => {}, fetcher, client = engineClient(storage), propose = () => {}, fill} = {}) {
  try {
    const contact = await contactDetails.read(storage, fetcher).catch(() => ({}));
    const page = await openStore(storage, {fetcher}).page('answers').text();
    const answered = new Set(page.split('\n').map(line => splitMark(line.replace(/^[-*]\s+/, '')).text.trim().toLowerCase()));   // a line's kind mark is the form's words (Gitar, #2326)
    const aliases = await sharedMeanings.lookup(storage).catch(() => []);   // the shared label meanings (cached; none with technical reports off)
    const items = (Array.isArray(payload?.items) ? payload.items : []).filter(item => !isPermit(storage, clean(item?.label)));   // a permit answer given on a form stays with its form, never a fact of the Profile: the table is the one place (owner, 21 Dec 2026)
    const {details, answers, jobOnly} = plan(items, {contact, answered, aliases});
    noteAnswered(storage, answers.map(each => each.label), 'checked', {url: String(payload?.job || '')});
    noteAnswered(storage, jobOnly.map(each => each.label), 'this_job_only', {url: String(payload?.job || '')});
    if (jobOnly.length) verdicts.noteJobOnly(storage, jobOnly.map(each => each.label), {url: String(payload?.job || '')});
    if (Object.keys(details).length) { const merged = await contactDetails.save(storage, {...contact, ...details}, fetcher); contactSaved(merged); }
    // Why (PR B2, owner 28 Oct 2026): what you typed is judged against What we learned like the fill's answers (lib/learnings.js), confirmed: it is yours. An
    // answer the AI did not judge waits with your words and is asked about again (lib/learn-later.js); with no AI set up it is a line under the form's own words.
    // Why (review of #5306): when the waiting list itself cannot be written, the answers are saved below under the form's own words; the person's Save never fails for it.
    const learnt = answers.length ? await learnings.learn(storage, {answers: answers.map(each => ({...each, state: ''})), client, fetcher, propose,
      owned: (await factsOf(storage, fetcher).catch(() => [])).map(fact => fact.label), job: {}, url: String(payload?.job || '')}).catch(error => { log('learned', 'the check could not run', {error: String(error?.message || error).slice(0, 200)}); return null; }) : null;
    if (learnt) verdicts.noteLearned(storage, learnt.evidence, {url: String(payload?.job || '')});   // payload.job: the job's link (extension/tab-identity.js jobOf)
    const filled = learnt ? await fillFacts(storage, learnt.owned, {fetcher, fill, url: String(payload?.job || '')}) : 0;
    if (!learnt) for (const {label, value} of answers) await questions.remember(storage, label, value, fetcher);
    // What is really in What we learned now: one the AI kept out (private, owned by Your details, this job's) was never written, so it is not counted (A254: "3 to What we learned" with 0 saved).
    const learned = learnt ? ['added', 'extended', 'conflicts', 'same'].reduce((sum, key) => sum + learnt.counts[key], 0) : answers.length, waits = learnt?.waiting || 0;
    const count = Object.keys(details).length + filled + learned;
    // Decisions, not content: how many, and which kind, never the values (lib/log.js).
    log('learned', `kept ${count} answer(s) you entered yourself: ${Object.keys(details).length + filled} to your details, ${learned} to What we learned, ${waits} waiting for the AI, ${Math.max(0, answers.length - learned - filled - waits)} not kept there (private, already elsewhere or this job's)`,
      {host: String(payload?.host || '').slice(0, 80), details: Object.keys(details)});
    tell(Object.keys(details).length + filled + (learnt ? learnt.counts.added + learnt.counts.extended : answers.length));   // what is new, once a batch (lib/learned-told.js); an answer said again is none
    return {ok: true, count};
  } catch (error) {
    log('learned', `could not keep the answers: ${error.message}`);
    return {ok: false, error: error.message};
  }
}

/**
 * The panel's Remember switch before the person decides (PR C, owner 28 Oct 2026: on by default, off when the question names the company). The AI's verdict
 * says it (lib/question-reuse.js: one_job, consent), no company-name match here; a question not judged stays on. -> {label: boolean}.
 */
export async function rememberDefaults(storage, labels, {client = engineClient(storage), company = '', host = '', confirmedUse = false} = {}) {
  const asked = (Array.isArray(labels) ? labels : []).map(clean).filter(Boolean).slice(0, 40);
  const {verdicts: known} = await verdicts.ensure(storage, asked, {company, host, ai: {client}, marketScope: confirmedUse})
    .catch(() => ({verdicts: verdicts.cached(storage)}));
  return Object.fromEntries(asked.map(label => {
    const entry = known[keyOf(label)];
    if (verdicts.isJobOnly(entry) || isPermit(storage, label)) return [label, false];
    // A confirmed Use can teach other employers only after the classifier establishes scope for this question.
    const reusable = confirmedUse
      ? !!entry?.topic && ['reusable', 'details'].includes(entry.reuse) && entry.marketPay === false && !entry.person_only && !entry.sensitive
      : !['one_job', 'consent'].includes(entry?.reuse);
    const marketPay = entry?.marketPay || entry?.topic === 'salary expectation' || entry?.fact === 'salary';
    return [label, reusable && !marketPay];
  }));
}
