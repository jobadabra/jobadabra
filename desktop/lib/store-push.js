// Sends this computer's jobs, applications and the phone's lists to the account's copy on our servers: only what changed, again after being offline (off).
// Contract: jobadabra-web docs/superpowers/specs/2026-12-30-server-store-design.md, "What the computer must push".
// Invariants: nothing is sent without the stored yes (lib/store-consent.js), and the site is asked before each push whether it still holds that yes; only the fields named in FIELDS leave (never CV, letters, answers, Profile, notes, messages);
// a change keeps its opId until the site has answered it, so a repeat does nothing twice; a table that was not read is never taken for emptied; `lists:meta` only after the first upload finished.
// A field the copy did not take ("kept": its own value stands) is never counted as sent: it is written down on the record (`kept`) and reported (`differs`), so nothing that reads the copy back may
// overwrite this computer's choice unasked. It goes again when the person changes it. Why: with this file lost, every row goes as new, nothing is read first, and the copy keeps what differs (31 Dec 2026).
// The copy outlives a loss here: jobs and applications another store does not hold are never deleted there, and a push that would delete most of a table holds those deletes back (brake()).
// Called by lib/store-run.js. Guard: test/unit/main/store-push.test.js.
import crypto from 'node:crypto';
import {call} from './hosted-search.js';
import {aged, personAt, pushAgain} from './store-age.js';
import * as storeConsent from './store-consent.js';
import * as storeId from './store-id.js';
import {asThisComputer, movedHere} from './store/device.js';

export const STATE_FILE = 'store-push.json';
export const OPS_MAX = 200, BYTES_MAX = 3_500_000;   // the route takes 200 changes and 4 MB a request
export const ROUTE = '/api/store/sync';
export const META_MS = 10 * 60_000;   // how old the header's date gets before it is sent again with nothing else changed: under the quarter-hour, so each one carries it and the phone's "Updated" stays true
export const MANY_GONE = 'many gone';   // the fixed reason: deletes held back (brake())
const REFUSALS = ['no consent', 'not trusted', 'taken'];   // the site's own words for a no; anything else reads as offline

/** What leaves, picked by name: a new field of a record stays on this computer until somebody adds it here and to the test. */
export const FIELDS = {
  applications: ['url', 'title', 'company', 'location', 'work_mode', 'stage', 'fit', 'next_step', 'next_interview', 'applied_on', 'via', 'origin', 'source', 'contract', 'ats', 'posted', 'tier',
    'seniority', 'created_at', 'updated_at'],
  matches: ['url', 'title', 'company', 'location', 'work_mode', 'fit', 'fit_detail', 'status', 'first_seen', 'tier', 'seniority', 'languages', 'salary', 'technologies', 'role_family',
    'workload', 'remote_scope', 'contract', 'deadline', 'posted', 'found_via', 'apply_route', 'last_update'],
};
// Of why a job scored, only the numbers leave: `reason`, `strengths`, `gaps` and `evidence` are written from the Profile and the CV and can quote them, and neither is part of the copy yet.
const PARTS = ['role_fit', 'location', 'compensation', 'growth', 'risk'];   // as src/stores/matches_sync.py names them
const plain = value => ['string', 'number', 'boolean'].includes(typeof value);
/** A value as it may leave: nothing nested goes whole, so a key added inside a record stays here until it is named. */
function clean(name, value) {
  if (name === 'fit_detail') return {parts: Object.fromEntries(PARTS.filter(part => typeof value.parts?.[part] === 'number').map(part => [part, value.parts[part]]))};
  if (Array.isArray(value)) return value.filter(plain);
  return plain(value) ? value : undefined;
}
/** What a list row may carry, also picked by name: a Focus step as lib/phone-lists.js cuts it, and only an application's place in Applying (the rest is in its own record). */
export const LIST_FIELDS = {focus: ['kind', 'title', 'company', 'line', 'due', 'tone', 'button', 'link', 'job'], applying: ['urlKey', 'step', 'section', 'mark', 'form', 'count']};
const META = 'lists/lists:meta';
const stable = value => (Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : value);
const same = (a, b) => JSON.stringify(stable(a ?? '')) === JSON.stringify(stable(b ?? ''));
const picked = (names, row) => Object.fromEntries(names.filter(name => row[name] !== undefined && row[name] !== null).map(name => [name, clean(name, row[name])]).filter(([, value]) => value !== undefined));

/**
 * The records as they would be sent: {"table/id": {table, id, urlKey, data}}. `tables`: {applications, matches}, each row with its `url_key`
 * (the app's one normalised link); a row without one is left here. Two rows of one link are one record, the first. `lists`: {focus, applying}
 * rows, each with its own `id` (one without is left here), of which only LIST_FIELDS and the order are taken. An Applying row carries `url`, and `lists.links` that url's `url_key`; its `urlKey`
 * is that job's record's, by which the site joins them, and a row whose job is in no table is left here; undefined when they were not read.
 */
export function recordsOf(tables = {}, lists) {
  const records = new Map();
  for (const table of Object.keys(FIELDS)) {
    const links = new Set();
    for (const row of tables[table] || []) {
      if (!row.id || !row.url_key || links.has(row.url_key)) continue;
      links.add(row.url_key);
      records.set(`${table}/${row.id}`, {table, id: String(row.id), urlKey: row.url_key, data: picked(FIELDS[table], row)});
    }
  }
  const keys = new Map(Object.keys(FIELDS).flatMap(table => tables[table] || []).filter(row => row.url && row.url_key).map(row => [row.url, row.url_key]));
  const known = new Set([...records.values()].map(record => record.urlKey));
  for (const [name, fields] of lists ? Object.entries(LIST_FIELDS) : []) {
    const own = name === 'applying' ? (lists[name] || []).map(row => ({...row, urlKey: lists.links?.[row.url] ?? keys.get(row.url)})).filter(row => known.has(row.urlKey)) : lists[name] || [];
    own.filter(row => row.id).forEach((row, order) => records.set(`lists/${name}:${row.id}`, {table: 'lists', id: `${name}:${row.id}`, data: {...picked(fields, row), order}}));
  }
  return records;
}

/** How many rows of the phone's lists are not among the records (a row without an id or a job, or two with one): a count only, never content. */
export const leftOut = (records, lists) => (lists ? Object.keys(LIST_FIELDS).reduce((n, name) => n + (lists[name]?.length || 0), 0) - [...records.keys()].filter(key => key.startsWith('lists/') && key !== META).length : 0);

// One change for a record that differs from what the site last took, or null. A list record is replaced whole; another sends the changed fields and what they were.
function changeOf(record, held) {
  if (held?.gone) return null;   // deleted on the server by someone: not brought back
  if (held && same(held.data, record.data) && held.urlKey === record.urlKey) return null;
  const before = held?.data || {};
  const names = record.table === 'lists' || !held ? Object.keys(record.data) : [...new Set([...Object.keys(record.data), ...Object.keys(before)])].filter(name => !same(record.data[name], before[name]));
  const set = Object.fromEntries(names.map(name => [name, record.data[name] ?? '']));
  const was = record.table === 'lists' ? {} : Object.fromEntries(names.filter(name => Object.hasOwn(before, name)).map(name => [name, before[name]]));
  return {table: record.table, id: held?.id || record.id, base: held?.rev || 0, set, ...(Object.keys(was).length ? {was} : {}), ...(record.urlKey ? {urlKey: record.urlKey} : {})};
}

/** The changes to send, each with its own new opId: [{key, data, op}]. Only tables that were read (`read`, a set of names) can have deletes. */
export function changesOf(records, sent, read, {forget = false} = {}) {
  const found = [];
  for (const [key, record] of records) {
    const op = changeOf(record, sent[key]);
    if (op) found.push({key, data: record.data, op: {opId: crypto.randomUUID(), ...op}});
  }
  for (const [key, held] of Object.entries(sent)) {
    const [table] = key.split('/');
    if (records.has(key) || !read.has(table) || key === META) continue;   // the header is no list row
    if (held.gone || !held.rev || (forget && Object.hasOwn(FIELDS, table))) { delete sent[key]; continue; }
    found.push({key, data: null, op: {opId: crypto.randomUUID(), table, id: held.id || key.slice(table.length + 1), base: held.rev, delete: true, ...(held.urlKey ? {urlKey: held.urlKey} : {})}});
  }
  return found;
}

// A clean-up of old jobs removes a few, or a minority. More than half of a table and more than ten at once, or all of it, has no everyday cause:
// an emptied, swapped or older database. Those deletes wait MANY_WAIT_MS, so a person can notice; then they go if the table has records again. An emptied table's never go by themselves.
export const MANY = 10, MANY_WAIT_MS = 7 * 24 * 60 * 60_000;
function brake(state, changes, records, now) {
  let kept = changes;
  for (const table of Object.keys(FIELDS)) {
    const gone = kept.filter(item => item.op.table === table && item.op.delete), here = [...records.keys()].filter(key => key.startsWith(`${table}/`)).length;
    const before = state.braked[table], waiting = gone.filter(item => before?.keys.includes(item.key)), fresh = gone.filter(item => !waiting.includes(item));
    const held = Object.entries(state.sent).filter(([key, value]) => key.startsWith(`${table}/`) && value.rev && !before?.keys.includes(key)).length;
    const many = fresh.length > 0 && ((!here && held >= 2) || (fresh.length > MANY && fresh.length * 2 > held));
    const due = before && here > 0 && now - before.at >= MANY_WAIT_MS;
    const stay = [...(due ? [] : waiting), ...(many ? fresh : [])];
    if (stay.length) state.braked[table] = {at: many || !before ? now : before.at, keys: stay.map(item => item.key)};
    else delete state.braked[table];
    kept = kept.filter(item => !stay.includes(item));
  }
  return kept;
}

function batches(pending) {
  const out = [];
  let batch = [], bytes = 0;
  for (const item of pending) {
    const size = Buffer.byteLength(JSON.stringify(item.op));
    if (batch.length && (batch.length >= OPS_MAX || bytes + size > BYTES_MAX)) { out.push(batch); batch = []; bytes = 0; }
    batch.push(item);
    bytes += size;
  }
  if (batch.length) out.push(batch);
  return out;
}

// A value the copy took, or kept its own for: what it did not take stays written on the record until the person changes that field again.
function taken(held, op, result, data) {
  const kept = [...(held?.kept || []).filter(field => !(field in op.set)), ...(result.kept || [])];
  return {rev: result.rev, id: result.id || op.id, urlKey: op.urlKey, data, ...(kept.length ? {kept} : {})};
}

// What one answer changes in the record of what the site holds. -> false when the same op must be sent again.
function settle(state, {key, data, op}, result) {
  if (!result || result.status === 'busy') return false;
  const held = state.sent[key], urlKey = op.urlKey;
  if (op.delete) {
    if (result.status === 'ok' || result.why === 'newer' || result.why === 'sent') delete state.sent[key];
  } else if (result.status === 'ok') state.sent[key] = taken(held, op, result, data);
  else if (result.status === 'gone') state.sent[key] = {gone: true};
  else if (result.status === 'taken') state.sent[key] = {rev: result.rev, id: result.id, urlKey, data: {}};   // another record holds this link: the next round sends ours onto it
  else if (result.status === 'invalid' || result.why === 'sent') state.sent[key] = {...held, id: held?.id || op.id, urlKey, data, ...(result.status === 'invalid' ? {untaken: true} : {})};   // never taken as it is: not asked again until it changes, and reported (`differs`)
  // any other refusal (the lists not open there yet, a text not checked) stays unsent and is built again next time
  if (result.status === 'ok' && op.table === 'lists' && key !== META) state.metaDue = true;
  return true;
}

const keptState = storage => { try { return JSON.parse(storage.readText(STATE_FILE)); } catch { return null; } };   // none yet
// Moved with nothing kept (never pushed, or unreadable) counts as a switch too: an id still in the settings is then the old store's.
const switchedFrom = (storage, state) => (movedHere(storage) ? !state?.moved_home : !!state?.moved_home);

/** Right after Move back, before the first round: the store's id is the old one's, and this computer is not yet a writer of the new one, so an Allow waits for that round. */
export function afterMoveBack(storage) {
  if (movedHere(storage) || !switchedFrom(storage, keptState(storage))) return;
  storeId.forget(storage);
  storage.saveSettings({storeCopiedAt: null});
}

/** The data just came back to this computer: what is kept of the copy from before the move is dropped, also when nothing was ever sent from there. */
export function noteMoveBack(storage) {
  storage.writeText(STATE_FILE, JSON.stringify({moved_home: true}));
  afterMoveBack(storage);
}

// A move of the data, either way, gives the account another store: what was sent and the store's id are the old one's.
function load(storage, yes) {
  const state = keptState(storage), moved = movedHere(storage), switched = switchedFrom(storage, state);
  if (switched) storeId.forget(storage);
  if (state?.yes === yes && !switched) return {braked: {}, ...state};
  return {yes, first: false, metaDue: true, sent: {}, pending: [], braked: {}, ...(moved && {moved_home: true})};   // another yes (given again after a withdrawal): the copy may be gone, send everything
}

/** This computer's own way to the route: {ok, store, results} or {ok: false, status, error}. It names the copy it knows, and asks for no records back. */
export const sitePost = (storage, options) => ops => {
  const body = {ops, since: Number.MAX_SAFE_INTEGER, ...storeId.asked(storage)};
  return movedHere(storage) ? asThisComputer(storage, ROUTE, {...options, body}) : call(storage, ROUTE, {...options, method: 'POST', body});
};

/** One request to the route -> why it was refused, or null. */
async function request(storage, post, ops, keepAnswer) {
  let answer;
  try { answer = await post(ops); } catch { answer = null; }
  if (!storeId.same(storage, answer)) return 'restarted';   // the copy was started again from another computer: this one sends nothing there
  if (!answer?.ok) return REFUSALS.includes(answer?.error) ? answer.error : 'offline';   // 'not trusted' / 'taken': the account's copy is another computer's, and this one may not write it
  keepAnswer?.(answer);
  return null;
}

// Only what the copy really took counts as sent.
function count(counts, op, result) {
  if (op.delete && result.why === 'newer') counts.refused++;
  else if (result.status === 'invalid') counts.invalid++;
  else if (result.status === 'ok' && !result.kept?.length) counts.sent++;
}

// The copy has no room: nothing more is added this round (the next one builds it again), but what was deleted here still goes, or a full copy would stay full for good.
async function onlyDeletes(storage, state, post, counts) {
  state.pending = state.pending.filter(item => item.op.delete);
  storage.writeText(STATE_FILE, JSON.stringify(state));
  return await send(storage, state, post, counts) || 'full';
}

async function send(storage, state, post, counts) {
  const save = () => storage.writeText(STATE_FILE, JSON.stringify(state));
  let again = false, through = 0;
  const total = state.pending.length, progress = () => { if (total > 1) counts.progress?.({sent: through, total}); };   // the card's bar: this push's own changes, never a guess
  progress();
  for (const batch of batches(state.pending)) {
    if (!storeConsent.agreed(storage)) return 'no consent';   // taken back while we were sending
    save();   // the opIds are on disk before they leave
    let answer;
    const failed = await request(storage, post, batch.map(item => aged(item, counts.now())), got => { answer = got; });
    if (failed) return failed;
    counts.asked = true;
    const results = new Map((answer.results || []).map(result => [result.opId, result]));
    if ([...results.values()].some(result => result.why === 'no consent')) return 'no consent';
    const done = new Set(), more = [];
    for (const item of batch) {
      const result = results.get(item.op.opId);
      if (!settle(state, item, result)) continue;
      done.add(item.op.opId);
      count(counts, item.op, result);
      more.push(...[pushAgain(item, result, counts.now(), () => crypto.randomUUID())].filter(Boolean));
    }
    state.pending = [...state.pending.filter(item => !done.has(item.op.opId)), ...more];   // a second try is on disk with the result that asks for it
    again ||= more.length > 0;
    through += batch.length;
    progress();
    if ([...results.values()].some(result => result.why === 'full')) return onlyDeletes(storage, state, post, counts);
    save();
  }
  if (again) return send(storage, state, post, counts);   // once each: the second try asks for no third
  return state.pending.length ? 'busy' : null;
}

// What a round that ended well did not copy: `differs` rows whose value there is not ours, `invalid` of them found in this round, `held` deletes that wait (brake()).
function notTaken(state, {refused, invalid}) {
  const differs = refused + Object.values(state.sent).filter(held => held.kept || held.untaken).length;
  return {...(differs ? {differs} : {}), ...(invalid ? {invalid} : {}), ...(Object.keys(state.braked).length ? {held: MANY_GONE} : {})};
}

async function run(storage, {tables, lists, made, changed, onProgress, language = 'en', now = Date.now, post = sitePost(storage), ask = () => storeConsent.consentState(storage)}) {
  const refused = reason => ({ok: false, reason, sent: 0});
  if (!storeConsent.agreed(storage)) return refused('no consent');
  // Asked first: another computer may have withdrawn (which deletes the copy) and agreed again. The site's own date of the yes then differs, and everything is sent anew.
  const site = await ask().catch(() => null);
  if (!site?.open) return refused('offline');
  if (!storeConsent.agreed(storage)) return refused('no consent');
  const state = load(storage, storage.settings().storeConsent?.yes?.at || ''), counts = {sent: 0, refused: 0, invalid: 0, now, progress: onProgress};
  const stop = reason => ({ok: false, reason, sent: counts.sent});
  follow(state, tables?.store);
  // What was on its way when we last stopped goes first, with the same opIds.
  let failed = await send(storage, state, post, counts);
  if (failed) return stop(failed);
  // Moved: the records are the account's own and are written there directly, so only the phone's lists go; the tables are read for their links.
  const copied = movedHere(storage) ? [] : Object.keys(FIELDS);
  const read = new Set([...copied.filter(table => Array.isArray(tables?.[table])), ...(lists ? ['lists'] : [])]);
  const all = recordsOf(tables, lists), records = copied.length ? all : new Map([...all].filter(([, record]) => record.table === 'lists')), changes = changesOf(records, state.sent, read, {forget: state.moved});
  state.pending = brake(state, changes, records, now()).map(item => ({...item, at: personAt(item.op, changed) || undefined}));
  if (copied.every(table => read.has(table))) delete state.moved;
  failed = await send(storage, state, post, counts);
  if (failed) return stop(failed);
  if (copied.every(table => read.has(table))) state.first = true;
  // The header the phone reads the date from: after the first upload, and whenever any list changed, with the locked copy's own `made`.
  // Also when its date is META_MS old after a round that read everything: with the computer on and nothing new, the phone must not say "Updated 75 min ago".
  const held = state.sent[META], old = held && copied.every(table => read.has(table)) && Date.parse(made) - Date.parse(held.data?.made) >= META_MS;
  if (state.first && (state.metaDue || old) && lists && made) {
    state.pending = [{key: META, data: {made, language, version: 1}, op: {opId: crypto.randomUUID(), table: 'lists', id: 'lists:meta', base: held?.rev || 0, set: {made, language, version: 1}}}];
    state.metaDue = false;
    failed = await send(storage, state, post, counts);
    if (failed || !state.sent[META]) state.metaDue = true;
    if (failed) { storage.writeText(STATE_FILE, JSON.stringify(state)); return stop(failed); }
  }
  storage.writeText(STATE_FILE, JSON.stringify(state));
  // Nothing to send proves nothing: ask with no change, so a copy another computer now writes, or started again, is not called up to date here.
  if (!counts.asked && (failed = await request(storage, post, []))) return stop(failed);
  return {ok: true, sent: counts.sent, ...notTaken(state, counts)};
}

const running = new WeakMap();
// Another store than the one this record was made from: what it lacks was not deleted by the person, so it is forgotten here and stays there. Matched by its link, a job both hold is one record.
function follow(state, store) {
  if (!store || state.store === store) return;
  if (state.store) { state.moved = true; state.braked = {}; state.pending = state.pending.filter(item => !item.op.delete || item.op.table === 'lists'); }
  state.store = store;
}
/**
 * Sends what changed since the last time. `tables`: recordsOf's (a table left out is not touched); `lists`, `made`, `language`: the phone's lists
 * and the locked copy's own date; `changed`: the person's own changes by link key (lib/store-age.js byKey); `onProgress({sent, total})`: changes the site has answered; `post(ops)`: the route; `ask()`: lib/store-consent.js consentState. -> {ok, sent, held?: 'many gone'} or {ok: false, reason: 'no consent' | 'not trusted' | 'taken' | 'restarted' | 'offline' | 'busy', sent}. One push at a time:
 * a call made while one runs waits for it and then runs.
 */
export function pushStore(storage, options = {}) {
  const next = (running.get(storage) || Promise.resolve()).catch(() => {}).then(() => run(storage, options));
  running.set(storage, next);
  return next;
}
