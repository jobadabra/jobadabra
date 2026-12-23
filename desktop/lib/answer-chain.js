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

/** Pure: the fields with what the form held at Send (`held`: [{label, value}]): a value of ours the person changed is a correction. A box not read is no correction (a form may empty itself). */
export function atSend(entries, held, at) {
  const queue = new Map();
  for (const each of (held || []).slice(0, MAX_FIELDS)) { const label = word(each?.label, 500); queue.set(label, [...(queue.get(label) || []), each.value]); }
  return entries.map(([key, each]) => {
    const now = queue.get(each.question)?.shift(), gave = each.kept || each.wrote, value = now === undefined ? null : keptValue(each.question, now)?.slice(0, MAX_CHARS) ?? null;
    if (value === null || !gave || !ours(each) || same(value, gave)) return [key, each];
    return [key, {...each, corrected: {at, value}}];
  });
}

/** Pure: a job's record -> {filled, corrected, held: {<reason>: n}}: fields we filled, those of them the person changed or cleared, and values we stopped, each field counted once however many refills. */
export function countsOf(record) {
  const fields = Object.values(record?.fields || {}), held = {};
  for (const each of fields) for (const reason of new Set([...(each.stopped || [])])) held[reason] = (held[reason] || 0) + 1;
  return {filled: fields.filter(each => each.everFilled || ours(each)).length, corrected: fields.filter(each => each.corrected).length, held};
}

const STOPPED = new Set(['our_mark']);   // the fixed reasons of the one check a value passes before a page takes it (extension/page/fill-theirs.js holdValues)
const stoppedOf = (old, next) => [...new Set([...(old?.stopped || []), ...next.looked.filter(step => step.result === 'rejected' && STOPPED.has(step.reason)).map(step => step.reason)])];

/** The chains in `folder`: note(jobUrl, fields, {hidden}), sent(jobUrl, held), read(jobUrl), forget(jobUrl), sweep(), list(). A job with no web address keeps nothing. */
export function createAnswerChains(folder, {now = Date.now} = {}) {
  const idOf = jobUrl => { const key = addressKey(jobUrl).replace(/\/$/, ''); return key && createHash('sha256').update(key).digest('hex').slice(0, 32); };
  const file = jobUrl => (folder && idOf(jobUrl) ? path.join(folder, `${idOf(jobUrl)}.json`) : '');
  const load = name => { try { const kept = JSON.parse(fs.readFileSync(name, 'utf8')); return kept?.version === 1 && now() - kept.at < KEEP_DAYS * DAY_MS ? kept : null; } catch { return null; } };
  const read = jobUrl => (file(jobUrl) ? load(file(jobUrl)) : null);
  const names = () => { try { return fs.readdirSync(folder).filter(name => /^[0-9a-f]{32}\.json$/.test(name)).map(name => path.join(folder, name)); } catch { return []; } };
  function write(jobUrl, fields) {
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    writePrivate(file(jobUrl), JSON.stringify({version: 1, jobUrl, at: now(), fields: Object.fromEntries(fields.slice(-MAX_FIELDS))}));
  }
  /** Adds one fill's fields to the job's chain. -> how many were noted. */
  function note(jobUrl, given, {hidden = []} = {}) {
    if (!file(jobUrl) || !Array.isArray(given)) return 0;
    const old = read(jobUrl)?.fields || {}, secret = new Set(hidden.map(label => String(label || '').slice(0, 200)));
    const next = keyed(given.slice(0, MAX_FIELDS).map(each => cleanField(each, secret)).filter(each => each.question));
    if (!next.length) return 0;
    const fields = new Map(Object.entries(old));
    for (const [key, each] of next) { const stopped = stoppedOf(old[key], each); fields.delete(key); fields.set(key, {...afterFill(old[key], each, now()), ...(stopped.length ? {stopped} : {})}); }
    write(jobUrl, [...fields]);
    return next.length;
  }
  function sent(jobUrl, held, {hidden = []} = {}) {
    const kept = read(jobUrl), secret = new Set(hidden);
    if (kept && held?.length) write(jobUrl, atSend(Object.entries(kept.fields), held.filter(each => !secret.has(each?.label)), now()));
  }
  const forget = jobUrl => { if (file(jobUrl)) fs.rmSync(file(jobUrl), {force: true}); };
  /** Drops the chains past KEEP_DAYS, unreadable, or over MAX_JOBS (the oldest first). -> how many. */
  function sweep() {
    const kept = names().map(name => ({name, at: load(name)?.at || 0})).sort((a, b) => b.at - a.at), gone = kept.filter((each, i) => !each.at || i >= MAX_JOBS);
    for (const {name} of gone) fs.rmSync(name, {force: true});
    return gone.length;
  }
  const forgetAll = () => { for (const name of names()) fs.rmSync(name, {force: true}); };
  return {note, sent, read, forget, forgetAll, sweep, list: () => names().map(load).filter(Boolean).sort((a, b) => b.at - a.at)};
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
  return kept ? countsOf(kept) : null;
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
