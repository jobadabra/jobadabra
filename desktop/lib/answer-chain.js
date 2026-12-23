// How each answer of a form came about, or why there was none: every place looked at in order, the fact that won, what was written and what the page kept, and the person's later correction. One file per job.
// Why (owner, 23 Dec 2026, via coordinator 27: "should we store as debugging data the chain of logic how an answer landed. Or how it didn't"): of 1,440 filled fields 611 said only "Claude (on the page)",
// 119 "the earlier fill" and 169 nothing, so a wrong answer could not be traced to its fact.
// Invariants: it holds the person's answers, so it stays in the app's own folder (0600, as kept-forms.js): never in the store, Notion, a log, a report or an upload. It goes when its job is deleted, dismissed
// or cancelled, and after KEEP_DAYS. A secret (a password, a code, an ID or bank number) is recorded without its value. Guards: test/unit/main/answer-chain.test.js, test/guards/safety/answer-chain-stays-here.test.js.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {keptValue} from '../shared/app-core/fill-values.js';
import {addressKey} from './form-address.js';
import {writePrivate} from './private-file.js';
import {jobOfTab} from './session-job.js';

export const KEEP_DAYS = 30, MAX_FIELDS = 150, MAX_JOBS = 300, MAX_CHARS = 500;
const DAY_MS = 24 * 60 * 60 * 1000, EARLIER = 'the earlier fill', MAX_LOOKED = 12, MAX_PAST = 5;
const YOU = /^you\b/;
const word = (value, max = 80) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const same = (a, b) => String(a ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === String(b ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const byYou = won => YOU.test(won?.place || '');

/** Pure: one field as the extension sent it, cut to its known parts; `hidden`: the questions whose value is never kept. */
export function cleanField(given, hidden = new Set()) {
  const question = word(given?.question, 500);
  const value = text => (hidden.has(question.slice(0, 200)) ? null : keptValue(question, text))?.slice(0, MAX_CHARS) ?? '';
  const step = ({place, result, reason, value: said, fact, category, confidence, quote, note, model, prompt} = {}) => Object.fromEntries(Object.entries({
    place: word(place), result: ['found', 'nothing', 'rejected'].includes(result) ? result : 'nothing', reason: word(reason, 200), value: value(said), fact: word(fact, 40), category: word(category, 40),
    confidence: word(confidence, 10), quote: value(quote), note: value(note), model: word(model, 60), prompt: word(prompt, 20)}).filter(([, each]) => each));
  return {question, field: word(given?.field, 200), type: word(given?.type, 30), required: !!given?.required, looked: (Array.isArray(given?.looked) ? given.looked : []).slice(0, MAX_LOOKED).map(step),
    won: given?.won?.place ? step({...given.won, result: 'found'}) : null, outcome: given?.outcome === 'filled' ? 'filled' : 'left', reason: word(given?.reason, 200), wrote: value(given?.wrote), kept: value(given?.kept)};
}

// Two boxes with one question are told apart by their order on the page.
function keyed(fields) {
  const seen = new Map();
  return fields.map(each => { const at = seen.get(each.question) || 0; seen.set(each.question, at + 1); return [`${each.question}\n${at}`, each]; });
}

const ours = each => each.outcome === 'filled' && !!each.won && !byYou(each.won);
// What a refill shows of the person's own change since: their other value in the place of ours, or the field they cleared.
function changedSince(old, next, at) {
  if (old.corrected || !ours(old)) return old.corrected || null;
  if (byYou(next.won) && !same(next.won.value, old.kept || old.wrote)) return {at, value: next.won.value || ''};
  return next.looked.some(step => byYou(step) && step.reason === 'cleared') ? {at, value: ''} : null;
}

/** Pure: a field's record after another fill. The first source stays when a refill only gave its value back; a new source takes its place and the old one is kept in `past`. */
export function afterFill(old, next, at) {
  if (!old) return {...next, at};
  const corrected = changedSince(old, next, at), marks = {...(old.everFilled || ours(old) ? {everFilled: true} : {}), ...(corrected ? {corrected} : {})}, past = old.past || [];
  const again = !!old.won && (next.won?.place === EARLIER || (!next.won && next.outcome === 'filled'));
  if (again) return {...next, at: old.at, won: old.won, looked: old.looked, refilled: {times: (old.refilled?.times || 0) + 1, at}, ...(past.length ? {past} : {}), ...marks};
  const before = old.won ? [...past, {...old.won, at: old.at}].slice(-MAX_PAST) : past;
  return {...next, at, ...(before.length ? {past: before} : {}), ...marks};
}

const OFFERED = 'shown to you, not typed';   // extension/page/answer-chain.js: an answer the AI proposed and nobody typed
const settledAs = (offer, value, at) => ({...offer, taken: same(value, offer.value) ? 'same' : 'other', takenAt: at});
/** Pure: what became of an answer we only proposed, kept through refills: {value, kind: "category:fact:confidence", at, taken: 'same' | 'other' once the person settled it}. Its own mark: a proposal is never a fill of ours (`won`) nor a correction. */
export function offeredOf(old, next, at) {
  const step = next.outcome === 'left' ? [...next.looked].reverse().find(each => each.result === 'found' && each.reason === OFFERED && each.value) : null;
  const offer = step && !same(step.value, old?.offered?.value) ? {value: step.value, kind: [step.category, step.fact, step.confidence].map(each => each || 'none').join(':'), at} : old?.offered;
  return offer && byYou(next.won) && next.won.value ? settledAs(offer, next.won.value, at) : offer;
}

/** Pure: the fields with what the form held at Send (`held`: [{label, value}]): a value of ours the person changed is a correction. A box not read is no correction (a form may empty itself). */
export function atSend(entries, held, at) {
  const queue = new Map();
  for (const each of (held || []).slice(0, MAX_FIELDS)) { const label = word(each?.label, 500); queue.set(label, [...(queue.get(label) || []), each.value]); }
  return entries.map(([key, entry]) => {
    const now = queue.get(entry.question)?.shift(), gave = entry.kept || entry.wrote, value = now === undefined ? null : keptValue(entry.question, now)?.slice(0, MAX_CHARS) ?? null;
    const each = value && entry.offered ? {...entry, offered: settledAs(entry.offered, value, at)} : entry;
    if (value === null || !gave || !ours(each) || same(value, gave)) return [key, each];
    return [key, {...each, corrected: {at, value}}];
  });
}

// Where a filled answer came from, in the four words the /privacy page names (owner, 23 Dec 2026): the CV counts as the saved details. A place not listed here, or a refill whose first source nobody recorded, is in no count.
const FROM = [['details', /^your (details|CV)/], ['kit', /^kit$/], ['ai', /^(AI|Claude \(on the page\))$/], ['setting', /^(standard answer \(demographics\)|your consent setting)$/]];
function fromOf(each) {
  const place = [each.won, ...[...(each.past || [])].reverse()].find(won => won && !byYou(won))?.place || '';
  return FROM.find(([, named]) => named.test(place))?.[0] || '';
}

/** Pure: a job's record -> {filled, corrected, from: {details, kit, ai, setting}, held: {<reason>: n}}: fields we filled, those of them the person changed or cleared, where ours came from, and values we stopped, each field counted once however many refills. */
export function countsOf(record) {
  const fields = Object.values(record?.fields || {}), held = {}, from = Object.fromEntries(FROM.map(([word]) => [word, 0]));
  for (const each of fields) for (const reason of new Set([...(each.stopped || [])])) held[reason] = (held[reason] || 0) + 1;
  const filled = fields.filter(each => each.everFilled || ours(each));
  for (const word of filled.map(fromOf).filter(Boolean)) from[word] += 1;
  return {filled: filled.length, corrected: fields.filter(each => each.corrected).length, from, held};
}

/** Pure: a job's record -> {<kind>: {same, other, open}}: the answers we only proposed, by what the person did with them. */
export function offersOf(record) {
  const kinds = {};
  for (const {offered} of Object.values(record?.fields || {})) if (offered) { kinds[offered.kind] ||= {same: 0, other: 0, open: 0}; kinds[offered.kind][offered.taken || 'open'] += 1; }
  return kinds;
}

const STOPPED = new Set(['our_mark', 'old_date']);   // the fixed reasons a value of ours is held back before the page (extension/page/fill-theirs.js holdValues, tab-pages.js withoutOurMarks)
const stoppedOf = (old, next) => [...new Set([...(old?.stopped || []), ...next.looked.filter(step => step.result === 'rejected' && STOPPED.has(step.reason)).map(step => step.reason)])];

/** Pure: a kit's origins as the engine wrote them (src/ai/kit_origins.py) -> what is kept of them; a secret question keeps no value and no line. */
export function cleanKit(given, at) {
  const answers = (Array.isArray(given?.answers) ? given.answers : []).slice(0, MAX_FIELDS).map(each => {
    const question = word(each?.question, 500), value = text => keptValue(question, text)?.slice(0, MAX_CHARS) ?? '';
    return {field: word(each?.field, 200), question, answer: value(each?.answer), fact: word(each?.fact, 40), quote: value(each?.quote), note: word(each?.note, 200)};
  }).filter(each => each.question || each.field);
  return answers.length ? {at, model: word(given.model, 60), prompt: word(given.prompt, 20), answers} : null;
}

/** Pure: a field as the extension sent it, its kit steps completed with what that kit answer rested on. An answer of another kit (its value differs) is left as it is. */
export function withKitOrigins(field, kit) {
  const held = kit?.answers.find(each => each.field && each.field === field?.field) || kit?.answers.find(each => each.question && same(each.question, field?.question));
  if (!held) return field;
  const full = step => (step?.place !== 'kit' || step.fact || (step.value && !same(String(step.value).slice(0, MAX_CHARS), held.answer)) ? step
    : {...step, fact: held.fact, quote: held.quote, model: kit.model, prompt: kit.prompt, note: held.note || (held.fact === 'none' ? 'nothing saved states it: the AI drafted it' : step.note)});
  return {...field, looked: Array.isArray(field.looked) ? field.looked.map(full) : field.looked, won: full(field.won)};
}

/** The chains in `folder`: note(jobUrl, fields, {hidden}), sent(jobUrl, held), read(jobUrl), forget(jobUrl), sweep(), list(); kitsFile(runId) and takeKits(file): what the kits of one engine run rested on. A job with no web address keeps nothing. */
export function createAnswerChains(folder, {now = Date.now} = {}) {
  const idOf = jobUrl => { const key = addressKey(jobUrl).replace(/\/$/, ''); return key && createHash('sha256').update(key).digest('hex').slice(0, 32); };
  const file = jobUrl => (folder && idOf(jobUrl) ? path.join(folder, `${idOf(jobUrl)}.json`) : '');
  const load = name => { try { const kept = JSON.parse(fs.readFileSync(name, 'utf8')); return kept?.version === 1 && now() - kept.at < KEEP_DAYS * DAY_MS ? kept : null; } catch { return null; } };
  const read = jobUrl => (file(jobUrl) ? load(file(jobUrl)) : null);
  const names = () => { try { return fs.readdirSync(folder).filter(name => /^[0-9a-f]{32}\.json$/.test(name)).map(name => path.join(folder, name)); } catch { return []; } };
  const pending = () => { try { return fs.readdirSync(folder).filter(name => /^kits-[\w-]+\.jsonl$/.test(name)).map(name => path.join(folder, name)); } catch { return []; } };
  function write(jobUrl, fields, kit) {
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    writePrivate(file(jobUrl), JSON.stringify({version: 1, jobUrl, at: now(), fields: Object.fromEntries(fields.slice(-MAX_FIELDS)), ...(kit ? {kit} : {})}));
  }
  /** Adds one fill's fields to the job's chain. -> how many were noted. */
  function note(jobUrl, given, {hidden = []} = {}) {
    if (!file(jobUrl) || !Array.isArray(given)) return 0;
    const {fields: old = {}, kit} = read(jobUrl) || {}, secret = new Set(hidden.map(label => String(label || '').slice(0, 200)));
    const next = keyed(given.slice(0, MAX_FIELDS).map(each => cleanField(withKitOrigins(each, kit), secret)).filter(each => each.question));
    if (!next.length) return 0;
    const fields = new Map(Object.entries(old));
    for (const [key, each] of next) {
      const stopped = stoppedOf(old[key], each), offered = secret.has(each.question.slice(0, 200)) ? null : offeredOf(old[key], each, now());
      fields.delete(key); fields.set(key, {...afterFill(old[key], each, now()), ...(stopped.length ? {stopped} : {}), ...(offered ? {offered} : {})});
    }
    write(jobUrl, [...fields], kit);
    return next.length;
  }
  function sent(jobUrl, held, {hidden = []} = {}) {
    const kept = read(jobUrl), secret = new Set(hidden);
    if (kept && held?.length) write(jobUrl, atSend(Object.entries(kept.fields), held.filter(each => !secret.has(each?.label)), now()), kept.kit);
  }
  /** Where one engine run writes what its kits rested on ('' with no folder): a private file here, so no backup or export takes it. */
  function kitsFile(runId) {
    if (!folder) return '';
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    return path.join(folder, `kits-${String(runId).replace(/[^\w-]/g, '')}.jsonl`);
  }
  /** Puts a finished run's kits into their jobs' chains and deletes the file. A line cut off by a stop is skipped. -> how many kits. */
  function takeKits(name) {
    let text = '', taken = 0;
    try { text = fs.readFileSync(name, 'utf8'); } catch { return 0; }
    for (const line of text.split('\n').filter(Boolean)) {
      let given = null;
      try { given = JSON.parse(line); } catch { continue; }
      const kit = file(given?.url) && cleanKit(given, now());
      if (kit) { write(given.url, Object.entries(read(given.url)?.fields || {}), kit); taken += 1; }
    }
    fs.rmSync(name, {force: true});
    return taken;
  }
  const forget = jobUrl => { if (file(jobUrl)) fs.rmSync(file(jobUrl), {force: true}); };
  /** Drops the chains past KEEP_DAYS, unreadable, or over MAX_JOBS (the oldest first). -> how many. */
  function sweep() {
    for (const name of pending()) takeKits(name);   // a run the app did not see end
    const kept = names().map(name => ({name, at: load(name)?.at || 0})).sort((a, b) => b.at - a.at), gone = kept.filter((each, i) => !each.at || i >= MAX_JOBS);
    for (const {name} of gone) fs.rmSync(name, {force: true});
    return gone.length;
  }
  const forgetAll = () => { for (const name of [...names(), ...pending()]) fs.rmSync(name, {force: true}); };
  return {note, sent, read, kitsFile, takeKits, forget, forgetAll, sweep, list: () => names().map(load).filter(Boolean).sort((a, b) => b.at - a.at)};
}

const instances = new WeakMap();
/** This app profile's chains (its folder `answer-chains`); an inert one for a storage with no folder (tests that pass `{}`). */
export function answerChainsFor(storage) {
  if (typeof storage?.path !== 'function') return createAnswerChains('');
  if (!instances.has(storage)) instances.set(storage, createAnswerChains(storage.path('answer-chains')));
  return instances.get(storage);
}

/** One application's counts (countsOf), or null when nothing is known of it: never read as 0. */
export function chainCounts(storage, jobUrl) {
  const kept = answerChainsFor(storage).read(jobUrl);
  return kept && Object.keys(kept.fields).length ? countsOf(kept) : null;   // a kit alone is no fill
}

/** POST /extension/answer-chain (token-checked like every visit route): a fill's `fields`, or what the form `held` at Send. The answer says only that it came. */
export const answerChainRoute = (storage, {demo = false} = {}) => payload => {
  const chains = answerChainsFor(storage), job = jobOfTab(payload?.pageUrl) || String(payload?.url || ''), hidden = Array.isArray(payload?.private) ? payload.private.map(String) : [];
  if (demo) return {ok: true};
  if (Array.isArray(payload?.held)) chains.sent(job, payload.held, {hidden});
  else chains.note(job, payload?.fields, {hidden});
  return {ok: true};
};

/** Registers the route and drops the chains past their days. */
export function registerAnswerChain({DEMO, server, storage}) {
  server.setVisitRoute('/extension/answer-chain', answerChainRoute(storage, {demo: !!DEMO}));
  if (!DEMO) answerChainsFor(storage).sweep();
}
