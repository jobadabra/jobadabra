// Ready to send, the app's calls to the site (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): is this install the owner's, send tonight's batch, start it now, read the morning's rows, mark a job Done.
// The install's own key (the one Free AI uses) is the only credential; the site answers 404 or 401 to anyone but the owner, so the card is shown only when `owner` says yes. Guard: test/unit/ready-fill/ready-site.test.js.
import {FREE_BASE} from './ai-free.js';
import {UNAVAILABLE, call as callWith, keyOf} from './hosted-search.js';
import {siteOffForUser, siteOffReason} from './recipes.js';
import {isTwin} from './twin.js';
import {read as keychainRead} from './keychain.js';
import {installId} from './pool-share.js';
import {installToken} from './install-token.js';
import {siteHeaders} from './device-secret.js';
import {signedIn} from './store/device.js';
import {fitBatch, recordSizeResult, sizeRefusal, withOwnAi} from './ready-batch.js';

// The install's key for the site. An install on its own engine (a CLI session, its own key) has no JPF1 key, so its token is asked for from the install id (as Free AI does) through lib/install-token.js, kept in settings:
// it is not saved as the Anthropic key, so the engine does not change. The owner is told by the site's READY_OWNER match (the install id), nothing else.
async function keyFor(storage, {fetcher = globalThis.fetch} = {}) {
  const own = keyOf(storage);
  if (own) return own;
  const install = installId(storage);
  if (!install) return '';
  const token = await installToken(storage, install, 'ai', {base: FREE_BASE.replace(/\/api\/ai$/, ''), fetcher});   // kept once asked; no new ask after a refusal until tomorrow
  return token ? `JPF1.${install}.${token}` : '';
}
// Every call carries the owner secret too, never the install id: the app's own store, else this Mac's Keychain item jobadabra.ready.owner_secret (read through lib/keychain.js, so a test or twin never reaches it).
// Without it the site opens no owner route and the card stays closed. Tests replace the reader.
let readKeychain = service => keychainRead(service, {account: 'jobadabra'});
export const useKeychainReader = fn => { readKeychain = fn; };
/** The owner secret for the Ready site: the stored READY_OWNER_SECRET, else the Keychain item jobadabra.ready.owner_secret, else "" (never throws). */
export const ownerSecret = storage => String(storage.secret('READY_OWNER_SECRET') || readKeychain('jobadabra.ready.owner_secret') || '');
const call = async (storage, route, options = {}) => callWith(storage, route, {...options, key: await keyFor(storage, options), headers: {'x-ready-owner': ownerSecret(storage)}});

// The server no longer holds the form (a deploy or the container's sleep dropped the held tabs, or the night ended): its 410 "gone", or a 404 that says "held".
export const GONE_LINE = 'The server no longer holds this filled form (it restarted or the night ended).';
const reasonOf = result => (result.error === UNAVAILABLE ? '' : String(result.error || ''));   // the site's own words, '' when it gave none
const isGone = result => result.status === 410 || (result.status === 404 && /\bheld\b/.test(reasonOf(result)));
// Only a refused owner reads "not on": a 401, or a 404 without a reason of Ready to send's own (the route is off). The site's reasons are said in plain words.
export const NOT_ON = 'Ready to send is not on for this install.';
const REASONS = {'no queued night to run': 'Nothing was sent for tonight yet: it has not been sent to the server yet.', 'already started': 'Filling has already started on the server.', 'the queue refused the night': 'The server could not hand the night to its filler just now. Try again in a minute.',
  'capped: this night reached its spending limit': 'This night reached its spending limit, so it is not filled again.', 'nothing is filling': 'Nothing is filling on the server now.',
  'already filling': 'This form is already being filled, or waits its turn.'};
const refusedOwner = result => result.status === 401 || (result.status === 404 && !reasonOf(result));
const words = result => (result.ok ? result : {ok: false, status: result.status, error: isGone(result) ? GONE_LINE : refusedOwner(result) ? NOT_ON : REASONS[reasonOf(result)] || result.error});

export const owner = async (storage, options) => (await call(storage, '/api/ready/state', options)).ok === true;
/** Whether our site knows this install as the owner's: true, false (it refused: 401, or a 404 with no reason), or null when it did not answer (never kept as a verdict). */
export const ownerKnown = async (storage, options) => { const result = await call(storage, '/api/ready/state', options); return result.ok ? true : refusedOwner(result) ? false : null; };
const clock = at => new Date(at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
// The morning's rows, or why the card cannot work right now, in plain words (the card is always shown and says this; owner, 18 Oct 2026: "show the card always... an error message/status and disabled buttons").
// -> {ok: true, batch, jobs} or {ok: false, why}.
export async function status(storage, {now = Date.now, ...options} = {}) {
  if (siteOffForUser()) return {ok: false, why: `Not in ${siteOffReason()}: it never reaches our server.`};
  if (!ownerSecret(storage)) return {ok: false, why: 'Only on the owner\'s install while it is tested.'};
  const key = await keyFor(storage, options);
  if (!key) {
    const wait = storage.settings().siteTokenWait?.ai || 0;
    return {ok: false, why: wait > now() ? `Our site gave this install no token today (its daily limit); asked again at ${clock(wait)}.` : 'Could not get this install\'s token from our site. Check the connection.'};
  }
  const result = await callWith(storage, '/api/ready/state', {...options, key, headers: {'x-ready-owner': ownerSecret(storage)}});
  if (result.ok) return result;
  return {ok: false, why: result.status === 401 || result.status === 404 ? 'Our site does not know this install as the owner\'s.' : `Our server did not answer${result.status ? ` (${result.status})` : ''}: ${result.error}`};
}
export const rows = async (storage, options) => words(await call(storage, '/api/ready/state', options));   // -> {ok, batch: {night, state, costUsd, expiresAt}, jobs: [...]}
async function postBatch(storage, body, options) {
  const refused = sizeRefusal(storage, body);
  if (refused) return refused;
  const result = await call(storage, '/api/ready/batch', {...options, method: 'POST', body});
  recordSizeResult(storage, body, result);
  return result;
}

/** Sends one fitting fill batch, returning a reason for each size omission. */
export async function send(storage, batch, options) {
  const packed = fitBatch(batch);
  const result = words(await postBatch(storage, packed.batch, options));
  return packed.skipped.length ? {...result, skipped: packed.skipped} : result;
}
export const again = async (storage, job, options) => words(await call(storage, '/api/ready/again', {method: 'POST', body: {job}, ...options}));   // a row's Fill again, from the night's own copy
/** Stops one form, or every waiting form without `job`. `of` {task, run}: only in that run, so an old Stop never ends a newer one. -> {ok, stopped} */
export const stop = async (storage, job, {of = {}, ...options} = {}) => words(await call(storage, '/api/ready/stop', {method: 'POST', body: job ? {job, ...of} : {}, ...options}));
export const runNow = async (storage, options) => words(await call(storage, '/api/ready/run', {method: 'POST', body: {}, ...options}));
export const done = async (storage, job, options) => words(await call(storage, '/api/ready/done', {method: 'POST', body: {job}, ...options}));
export const deleteAll = async (storage, options) => words(await call(storage, '/api/ready/data', {method: 'DELETE', ...options}));
export const handoff = async (storage, job, options) => words(await call(storage, `/api/ready/handoff?job=${encodeURIComponent(job)}`, options));   // -> {ok, url, storage, sessionStorage, snapshot}: Open in my browser
// Watch the fill: the night's video of one form, as bytes (the site keeps it sealed, deleted with the form's data). -> {ok, bytes} or {ok: false, error}.
export async function video(storage, job, {fetcher = globalThis.fetch, ...options} = {}) {
  if (siteOffForUser()) return {ok: false, error: `Not in ${siteOffReason()}: it never reaches our server.`};
  const key = await keyFor(storage, {fetcher, ...options});
  if (!key) return {ok: false, error: 'Ready to send is not on for this install.'};
  try {
    const response = await fetcher(`${FREE_BASE.replace(/\/api\/ai$/, '')}/api/ready/video?job=${encodeURIComponent(job)}`, {headers: {...siteHeaders(storage, key), 'x-ready-owner': ownerSecret(storage)}});
    if (!response.ok) return {ok: false, error: response.status === 404 ? 'No video was kept for this form.' : `Our server did not answer (${response.status}).`};
    return {ok: true, bytes: new Uint8Array(await response.arrayBuffer())};
  } catch { return {ok: false, error: 'Could not reach Jobadabra just now. Check your connection.'}; }
}
export const link = async (storage, job, options) => words(await call(storage, '/api/ready/link', {method: 'POST', body: {job}, ...options}));   // -> {ok, url, expiresAt}: the 10-minute live-view link for one form

// Cloud apply readiness (cloud browser runner 3/4, spec 2026-11-08-cloud-browser-runner-design.md): an Always on install posts the forms of its top matches, starts the read, takes each read once, and can Stop it.
// The install's key alone opens these (an owner's secret, when set, is sent as before and changes nothing). The site's own words say a refusal: 402 "AI credit is used up", 429 "today's cloud checks are used up".
const readWords = result => (result.ok ? result : {ok: false, status: result.status, error: result.status === 401 || (result.status === 404 && !reasonOf(result)) ? 'Cloud checks are not available for this install right now.' : result.error});
/** Posts the top matches' forms as one readiness night (`jobs`: [{id, url, title, company}]; `ai`: the person's own Anthropic key (sk-ant-…) or ''). -> {ok, batch, queued} or {ok: false, status, error} in the site's own words (402 credit used up, 429 today's cap); never throws. */
export const readSend = async (storage, jobs, {ai = '', now = () => new Date(), ...options} = {}) => readWords(await postBatch(storage, withOwnAi({task: 'readiness', night: now().toISOString().slice(0, 10), jobs}, ai), options));
/** Starts the queued readiness night now. -> {ok} or {ok: false, status, error}; never throws. */
export const readStart = async (storage, options) => readWords(await call(storage, '/api/ready/run', {method: 'POST', body: {task: 'readiness'}, ...options}));
// One call takes both the readiness reads and the Full automation outcomes (the site removes each once taken), so whoever calls hands what it did not ask for to the others: `onTaken` (cs 4/4: lib/cloud-read.js for reads, lib/cloud-auto.js for outcomes).
const listeners = new Set();
/** Registers `fn(got)`, called with every successful /reads answer; -> its remover. A listener that throws is ignored: the call's own answer is never lost to it. */
export const onTaken = fn => { listeners.add(fn); return () => listeners.delete(fn); };
/** -> {ok, reads: [{job, state: read | unreadable | failed, read, why}], pending, submits: [{job, night, state, why, outcome, ms}], pendingSubmits}; what is taken here is removed from the site (at most once) and also told to every `onTaken` listener. */
export const readTake = async (storage, options) => {
  const got = readWords(await call(storage, '/api/ready/reads', {method: 'POST', body: {}, ...options}));
  if (got.ok) await Promise.allSettled([...listeners].map(async listener => listener(got)));   // all start at once: a slow one never holds another back (code review of cs 4/4)
  return got;
};
/** Stops the readiness night: the site ends it and its unread forms are told as failed. -> {ok, stopped} or {ok: false, status, error}; never throws. */
export const readStop = async (storage, options) => readWords(await call(storage, '/api/ready/stop', {method: 'POST', body: {}, ...options}));

// Cloud Full automation (cs 4/4, spec "cs 4/4 Design"): the Mac's confirmed items go as ONE auto night, started at once. 402 = Pro only, 404 = not available yet, 409 = this day's night already started; the site's own words say so.
/** Posts the items as one auto night: `batch` is lib/ready-batch.js buildBatch's batch with each job carrying its `item` (the Mac's own queued stamp), `night` = the UTC day. -> {ok, batch, queued} or {ok: false, status, error}; never throws. */
export const autoSend = async (storage, batch, {ai = '', ...options} = {}) => readWords(await postBatch(storage, withOwnAi({...batch, task: 'auto'}, ai), options));
/** Starts the queued auto night now. -> {ok} or {ok: false, status, error}; never throws. */
export const autoRun = async (storage, options) => readWords(await call(storage, '/api/ready/run', {method: 'POST', body: {task: 'auto'}, ...options}));
// Scheduled runs on our servers (lib/cloud-runs.js; the site's api/ready-scheduled.js). The answers are passed on as they are: the status says whether the site holds anything.
/** Hands over one run: `batch` is lib/ready-batch.js buildBatch's, with `task`, `run`, `night` and `fillAt`. -> {ok, state?} or {ok: false, status?, error}. */
export const runSend = async (storage, batch, {ai = '', ...options} = {}) => postBatch(storage, withOwnAi(batch, ai), options);
/** "This computer does it": -> {ok, held}. held false: the server never runs it. */
export const runTakeBack = async (storage, body, options) => call(storage, '/api/ready/takeback', {method: 'POST', body, ...options});
/** -> {ok, runs: [{run, task, state, at, jobs: [{job, state, wall}]}], attempts: [{job, at, state}]}. */
export const runsRead = async (storage, since, options) => call(storage, `/api/ready/runs?since=${encodeURIComponent(since)}`, options);
/** Stops these jobs of the auto night one by one (the whole-night stop would also end a readiness night). -> {ok}: true only when every one was stopped. */
export const autoStop = async (storage, jobs, options) => ({ok: (await Promise.all((jobs || []).map(job => stop(storage, job, options)))).every(result => result.ok)});

// A form our server keeps open for its person (lib/held-form.js). Off for everyone until the plan's last part is approved: only JOBADABRA_HELD_FORMS=1 opens it, and never the live-test twin, which holds a copy of the owner's key.
export const heldFormsOn = () => process.env.JOBADABRA_HELD_FORMS === '1' && !isTwin() && !siteOffForUser();
/** What the site says of this job's held form and its one press -> {ok, form, press} or {ok: false, status?, error}. The install's key alone; never throws. */
export async function heldForm(storage, job, options = {}) {
  const none = {ok: true, form: {held: false, ended: 'not_held'}};
  if (!heldFormsOn()) return none;
  const got = await callWith(storage, `/api/ready/form?job=${encodeURIComponent(job)}`, {...options, key: await keyFor(storage, options)});
  return got.status === 404 ? none : got;   // the route answers 200 for every form, also one that is over: a 404 is a site that holds no forms (agreed with the site's side, 23 Dec 2026), not a connection to try again
}
/** Tells the site its copy of this form can go: `done` 'kept' (it is on this computer) | 'sent' | 'cancelled'. May be told again. -> {ok} or {ok: false, status?, error}; never throws. */
export const heldDone = async (storage, job, done, options = {}) => (heldFormsOn() ? callWith(storage, '/api/ready/form', {method: 'POST', body: {job, done}, ...options, key: await keyFor(storage, options)}) : {ok: false, error: UNAVAILABLE});
/** Opens its live view, the key in a header and never in the address -> {send(object), close()}; `closed` is heard once, also for a connection that never opened (then it throws too). */
export async function heldSocket(storage, job, {message, closed}, {WebSocketClass = globalThis.WebSocket, timeout = 15000, ...options} = {}) {
  const key = heldFormsOn() ? await keyFor(storage, options) : '';
  if (!key) throw new Error('no key for the held form');
  const socket = new WebSocketClass(`${FREE_BASE.replace(/\/api\/ai$/, '').replace(/^http/, 'ws')}/api/ready/live?job=${encodeURIComponent(job)}`, {headers: siteHeaders(storage, key)});
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error('the live view did not open')); socket.close(); }, timeout);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('the live view was refused')); });
    socket.addEventListener('close', () => { clearTimeout(timer); reject(new Error('the live view closed')); closed(); });
    socket.addEventListener('message', event => { let given; try { given = JSON.parse(event.data); } catch { return; } message(given); });
  });
  return {send: given => { if (socket.readyState === 1) socket.send(JSON.stringify(given)); }, close: () => socket.close()};
}
const LOCK_ANSWER_MS = 8000;
// A moved account, and one being moved either way, lets only its signed-in computer send (jobadabra-web api/ready-lock.js movedRefusal). Nothing of the sign-in goes otherwise.
const signInHeader = storage => { const {store, serverMove} = storage.settings?.() || {}, token = (store === 'server' || (serverMove && serverMove.state !== 'done')) && signedIn(storage).token; return token ? {'x-account-device': token} : null; };
/** The site's lock on one application, {do: take | renew | give | send | told | answer, job, …} (lib/send-owner.js): as long as a person waits at a pressed Send, then no answer. Never throws. */
export const lock = async (storage, body, {fetcher = globalThis.fetch, ...options} = {}) => { const signIn = signInHeader(storage), within = (url, init) => fetcher(url, {...init, ...(init?.headers?.['x-account-device'] && {redirect: 'error'}), signal: AbortSignal.timeout(LOCK_ANSWER_MS)});
  return callWith(storage, '/api/ready/lock', {method: 'POST', body, ...options, ...(signIn && {headers: signIn}), fetcher: within, key: await keyFor(storage, {fetcher: within})}); };
