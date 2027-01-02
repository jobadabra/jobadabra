// Moves the person's home (Notion, or this computer's own files) to the account's database on our servers in one go (owner, 1 Jan 2027; ONE-DATABASE.md). Offered only to an account our site says `whole` to: none today.   // about Notion
// Invariants: the home it came from (`serverMove.from`, unset: Notion) is only read, and stays the home until the engine found both sides the same AND the account took the commit; cut off anywhere before that, nothing changed and the next try goes on (same move id).
// A local home's files are never moved aside or removed. Everything of the person goes (owner, 1 Jan 2027: "Let's keep the data in one place"); only keys and sign-ins stay (data-sorted.js).
// Only the account's own word about this move id says it was not done (commit, whereIs); while it is not confirmed, a mark keeps this computer's copy from being emptied.
// A commit without an answer may have gone through: then this computer is on the account at once and its changes wait in the cache's queue (the site takes none before the commit), and finishMove() asks again.
// A move belongs to the account that began it (serverMove.account): with another one signed in nothing is asked, read into place, replaced or dropped (sameAccount, tied).
// Guard: test/unit/main/server-move.test.js, server-move-cut.test.js, tests/unit/stores/test_store_move_account.py.
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {filesThatGo, settingsThatGo} from './data-sorted.js';
import * as inFlight from './engine-runs-in-flight.js';
import {cannotMove, AHEAD, FOLDER, oneAtATime, pass, putInPlace} from './home-move.js';
import {addedBoards} from './hosted-search.js';
import {log as appLog} from './log.js';
import * as pause from './moving-pause.js';
import {forgetNotion, rememberNotion} from './notion-after-move.js';
import * as pipelineRun from './pipeline-run.js';
import {collected, noPhones, writableLater} from './presses-before-move.js';
import {SITE} from './updater.js';
import {writePrivate} from './private-file.js';
import {openApplications} from './terminals.js';
import {agreedWhole} from './store-consent.js';   // an older yes says "Answers to private questions stay on this computer": with it nothing is sent
import {accountRows, bookAfterMove, heldNow, plain} from './store/carry.js';
import {signedIn} from './store/device.js';
import {moveCall} from './store/move-calls.js';
import {cacheFolder} from './store/server.js';

const OWN = path.join(FOLDER, 'own.json');
const STILL = path.join(FOLDER, 'still');   // each own file as it stood when the pause began (freeze)
const UNCONFIRMED = 'move-not-confirmed';   // src/stores/server_signout.py: while it lies there nothing empties this computer's copy
const COMMIT_TRIES = 3, COMMIT_WAIT_MS = 2000;

/** The home a move would take from, or took from: 'notion' or 'sqlite' (this computer's own files). */
export const sourceOf = storage => {
  const move = standing(storage), {store} = storage.settings();
  if (store === 'server' && move?.to === 'server') return move.from || 'notion';   // the record, also once done: the window's words follow it
  return store === 'sqlite' ? 'sqlite' : 'notion';
};
/** Why the data cannot go to our servers, '' when it can. Why (3 Jan 2027, first testers): most keep their data on this computer, and the rule for a move out of Notion turned them away. */
const cannotGoUp = storage => {
  const {store, cloud, telegramCloud} = storage.settings();
  if (store !== 'sqlite') return cannotMove(storage);
  return cloud?.repo || telegramCloud ? 'cloud' : '';
};
/** Whether this computer could move: signed in, with its home here or in Notion. The window asks our site too (lib/move-data-handlers.js): only an account it says `whole` to is offered it. */
export const offered = storage => !!signedIn(storage).token && !cannotGoUp(storage);

/** Where a move stands: {id, to: 'server' | 'mac', state: 'copying' | 'commit' | 'drop' (the way back stopped: the account is to take changes again) | 'done', counts}, or null. */
export const standing = storage => storage.settings().serverMove || null;
/** Writes where the move stands (`undefined`: no move), with `more` settings in the same save, so the store and the move never disagree. Throws when settings.json cannot be written. */
export const note = (storage, serverMove, more = {}) => storage.saveSettings({serverMove, ...more});

/**
 * In the pause: each own file as it stands now, which is what the engine compares against (src/stores/move_own.py `still`). A change made after this is later than what is noted as held (heldNow), so it is carried after the move. A clone where the disk can make one.
 * Why (2 Jan 2027, the owner's move): the app goes on writing some of its own files while it is paused; one rewritten between being sent and being compared never came out equal.
 */
function freeze(storage, names) {
  const still = storage.path(STILL);
  for (const name of names) {
    const copy = path.join(still, name);
    fs.mkdirSync(path.dirname(copy), {recursive: true, mode: 0o700});
    try { fs.copyFileSync(storage.path(name), copy, fs.constants.COPYFILE_FICLONE); } catch (error) { if (error.code !== 'ENOENT') throw error; }   // gone since it was listed
  }
  return still;
}

/** What lies only in the app's folder and goes too, as the engine reads it (src/stores/move_own.py). */
function writeOwn(storage, boards) {
  const {files, unsorted, unread} = filesThatGo(storage.dir);
  if (unread.length) throw new Error(`${unread.length} file(s) or folder(s) could not be read`);   // the move must not call itself whole
  const settings = {...accountRows(storage, boards), preferences: settingsThatGo(storage.settings())};
  fs.mkdirSync(storage.path(FOLDER), {recursive: true});
  const names = files.map(file => file.name);
  fs.rmSync(storage.path(STILL), {recursive: true, force: true});   // an earlier pass's
  writePrivate(storage.path(OWN), JSON.stringify({root: storage.dir, files: names, ...(pause.moving() && {still: freeze(storage, names)}), settings: Object.fromEntries(Object.entries(settings).map(([id, data]) => [id, plain(data)]))}));
  return unsorted.length;
}

/** Whether the account signed in here is `account`, the one the standing move began with. */
export const sameAccount = (storage, account = standing(storage)?.account) => !account || signedIn(storage).account === account;
/** What the person has to do about a move that cannot go on, as the window's word (i18n pagesMoveData), '' when nothing. */
export function noticeOf(storage) {
  const move = standing(storage);
  if (!['commit', 'drop'].includes(move?.state)) return '';
  if (!signedIn(storage).token) return 'signedOut';
  if (!sameAccount(storage)) return 'otherAccount';
  if (move.waiting) return move.waiting === 'consent' ? 'consentAgain' : 'signedOut';
  if (move.refused) return 'refusedMove';
  return move.state === 'commit' && move.to === 'server' ? 'unconfirmed' : '';
}
/** `call`, for the account of the standing move only.
 * Why (Scout feed coverage, 1 Jan 2027): signed in with another account during an unconfirmed move, this computer asked that one, heard "no such move", and the way back put its empty data in place of the person's. */
export const tied = call => async (storage, act, body) => (sameAccount(storage) ? call(storage, act, body) : {ok: false, status: 0, error: '', why: 'account'});

/** What this computer's engine needs to reach the account for this move; the app's own runs are still on Notion. */
function envFor(storage, moveId) {
  const {token, account} = signedIn(storage);
  return {JOBADABRA_SITE: SITE, JOBADABRA_DEVICE_TOKEN: token, JOBADABRA_ACCOUNT_ID: account, JOBADABRA_MOVE: moveId};
}

/** Why the account did not let the move begin. */
export const refusedFor = ({status, why, error}) => {
  if (status === 0) return ['offline', 'account'].includes(why) ? why : 'stopped';
  return {401: 'signed out', 403: 'consent', 429: 'busy'}[status] || why || error || 'stopped';
};

/** No answer, or "later" (429): neither a yes nor a no. */
const open = said => !said.ok && (!said.status || said.status === 429);

/** Asks for the commit, a few times while nothing answers. -> {ok: true}, {ok: false, status, …} only when it was surely not done, or {ok: false, status: 0}: not known. */
export async function commit(call, storage, {id, counts}, wait) {
  let unsure = false;
  for (let at = 0; at < COMMIT_TRIES; at++) {
    if (at) await wait(COMMIT_WAIT_MS);
    const said = await tied(call)(storage, 'commit', {moveId: id, counts});
    if (said.ok) return said;
    // Why (Scout feed coverage, 1 Jan 2027): a try without an answer may have been done, so a later refusal (signed out, too many) says nothing about it. Believed, this computer
    // went back to Notion beside an account that had taken over.
    if (!open(said)) return unsure ? {ok: false, status: 0} : said;
    unsure = true;
  }
  return {ok: false, status: 0};
}

/** What the account itself says of this move: 'done', 'open' (it waits for the commit), 'gone' (it is in another move or in none), or 'unknown'. Nothing but these words decides after a refusal. */
export async function whereIs(call, storage, id) {
  const said = await tied(call)(storage, 'state', {});
  if (!said.ok || !['mac', 'moving', 'moved'].includes(said.state)) return 'unknown';
  if (said.moveId !== id && said.state === 'moving' && said.to === 'mac') return 'unknown';   // another computer is moving back: the account was the home, perhaps by this very move
  return said.moveId !== id ? 'gone' : said.state === 'moving' ? 'open' : 'done';
}

const marker = storage => path.join(cacheFolder(storage, standing(storage)?.account || signedIn(storage).account), UNCONFIRMED);
/** The account has confirmed: its copy here is a cache like any other again (the mark goes first: cut off in between, the commit is only asked again). */
function confirmed(storage) {
  const move = standing(storage);
  if (move.to === 'server') fs.rmSync(marker(storage), {force: true});
  note(storage, {...move, state: 'done', refused: undefined, waiting: undefined});
}

/** The id of a try that was cut off, which goes on, or a new one. A half copy made for another account goes first: Notion still has everything. */
function idOfThisTry(storage) {
  const begun = standing(storage);
  if (begun?.state !== 'copying' || begun.to !== 'server') return randomUUID();
  if (sameAccount(storage)) return begun.id;
  fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});
  return randomUUID();
}

const tellUnsorted = (log, count) => { if (count) log('store', 'files nobody sorted stay here', {count}); };
// The engine's tables (src/stores/move.py ENTITIES, and 'own'). Why (2 Jan 2027): a run stopped with 'differs' and nothing said where. Only these names and whole numbers reach the log.
const COMPARED = ['texts', 'applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs', 'own'];
const differing = differs => Object.fromEntries(COMPARED.filter(name => Number.isInteger(differs[name])).map(name => [name, differs[name]]));
// What stayed behind, as counts by table and kind, never names. Why (2 Jan 2027): the window shows none of it, so the log is where it can be told from.
const leftCounts = left => left.reduce((counts, {where, kind}) => {
  const key = `${[...COMPARED, 'profile', 'account'].includes(where) ? where : 'other'}.${['page_text', 'page_files', 'cv_version', 'cv_not_fetched'].includes(kind) ? kind : 'text'}`;
  return {...counts, [key]: (counts[key] || 0) + 1};
}, {});
const stoppedWith = log => answer => { log('store', 'move to the account stopped', {why: answer.why, ...(answer.differs && {differs: differing(answer.differs)})}); return {ok: false, reason: answer.why, ...(answer.files && {files: answer.files}), ...(answer.records && {records: answer.records})}; };

/** One reading of Notion and what this computer alone holds, sent to the account. -> pass()'s answer, or {ok: false, why: 'account'}: signed in elsewhere since. */
async function copyOnce(storage, {id, boards, run, onProgress, log, ...how}) {
  if (!sameAccount(storage)) return {ok: false, why: 'account'};
  const env = envFor(storage, id);
  tellUnsorted(log, writeOwn(storage, boards));
  return pass(storage, run, onProgress, {from: sourceOf(storage), to: 'server', own: storage.path(OWN), env, ...how, ahead: fs.existsSync(storage.path(AHEAD)) ? storage.path(AHEAD) : ''});
}

/**
 * After the switch this computer is on the account: nothing that fails may answer "stopped", which the window words as "still on Notion". Only the account's clear no goes back.   // about Notion
 * -> {refused: why} or {confirmed: whether the account has answered that it took the move}.
 */
async function settle(storage, {call, wait, log, id, account, from, place, backup}) {
  const failed = what => error => log('store', `moved to the account, ${what} failed`, {error: error.code || error.name});
  let said = {ok: false, status: 0};
  try { said = await commit(call, storage, standing(storage), wait); } catch (error) { failed('asking for the commit')(error); }
  if (!said.ok && said.status) {   // the account says no: back on Notion at once; the pause still held every write
    note(storage, {id, account, to: 'server', from, state: 'copying'}, {store: from, storeMovedAt: undefined, storeArchive: undefined});
    fs.rmSync(storage.path(place), {recursive: true, force: true});   // the copy never became the account's home: what lay there before comes back
    if (backup) fs.renameSync(path.join(backup, place), storage.path(place));
    return {refused: refusedFor(said)};
  }
  try {
    if (said.ok) confirmed(storage);
    if (from === 'notion') rememberNotion(storage, storage.path(FOLDER));
    else forgetNotion(storage);
    fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});
    fs.rmSync(storage.path(AHEAD), {recursive: true, force: true});   // read for this move: done with, and it holds the person's words
  } catch (error) { failed('tidying up')(error); }   // asked again at the next start (finishMove)
  return {confirmed: said.ok};
}

/** The copy is whole: make it this computer's home and have the account take over. -> the move's answer. The caller holds the pause. */
async function switchAndCommit(storage, {id, account, from, checked, held, now, call, wait, stopped, log}) {
  // Switched first, then committed: cut off in between, this computer asks for the commit again and never goes on writing to Notion beside an account that already took over.
  if (!sameAccount(storage)) return stopped({why: 'account'});
  const place = path.relative(storage.dir, cacheFolder(storage, account));
  const filled = path.join(FOLDER, path.relative('data', place));
  fs.writeFileSync(path.join(storage.path(filled), UNCONFIRMED), '');
  const backup = putInPlace(storage, now, checked, [[filled, place]]);
  bookAfterMove(storage, cacheFolder(storage, account), held);   // before the home is switched: cut off from here on, the next look still knows what both held (a stopped move's book is never read: the carry works only on our servers)
  note(storage, {id, account, to: 'server', from, state: 'commit', counts: checked.held}, {store: 'server', storeMovedAt: now.toISOString(), storeArchive: backup || undefined});
  const said = await settle(storage, {call, wait, log, id, account, from, place, backup});
  if (said.refused) return stopped({why: said.refused});
  log('store', 'moved to the account', {...checked.counts, joined: checked.joined.length, left: checked.left.length, ...(checked.left.length && {kinds: leftCounts(checked.left)}), ...(checked.unlisted && {unlisted: checked.unlisted}), answered: said.confirmed});
  return {ok: true, counts: checked.counts, joined: checked.joined, left: checked.left, ...(!said.confirmed && {unconfirmed: true})};
}

/** Notion → our servers. See moveOnce. */
export const moveToOurServers = (...given) => oneAtATime(() => moveOnce(...given));

/**
 * `onStage('copying' | 'checking')`, `onProgress({entity, done, total})`: as home-move.js. -> {ok: true, counts, joined, left}, or {ok: false, reason, files}: `files` too big to go.
 */
async function moveOnce(storage, {run = pipelineRun.run, call = moveCall, boardsOf = addedBoards, phones = noPhones, onProgress = () => {}, onStage = () => {}, settled = inFlight.settled, log = appLog,
  now = new Date(), wait = ms => new Promise(done => setTimeout(done, ms)), claude = openApplications} = {}) {
  const reason = cannotGoUp(storage);
  if (reason) return {ok: false, reason};
  if (!agreedWhole(storage)) return {ok: false, reason: 'consent'};
  // Why (2 Jan 2027): such a session writes to Notion through Claude's own tools, which nothing here can stop: what it writes after the move would stay behind.
  const inClaude = () => ({ok: false, reason: 'claude', names: claude()});
  if (claude().length) return inClaude();
  const {account} = signedIn(storage), id = idOfThisTry(storage), from = sourceOf(storage);
  const stopped = stoppedWith(log);
  log('store', 'move to the account started', {});
  onStage('copying');
  note(storage, {id, account, to: 'server', from, state: 'copying'});
  const began = await tied(call)(storage, 'begin', {moveId: id, to: 'server'});
  if (!began.ok) return stopped({why: refusedFor(began)});

  const boards = await boardsOf(storage);   // through the engine, so before the pause, which holds every other run
  const copy = how => copyOnce(storage, {id, boards, run, onProgress, log, ...how});
  // Why (2 Jan 2027, the owner): one copy in the open, then one check in the pause, and that's it. Our own runs write all through the copy, so comparing rounds after it, of about
  // 14 minutes each, kept finding a change. The check reads Notion once and confirms what it brought over from our servers alone (src/stores/move.py `check`).
  const copied = await copy({rounds: 1});
  if (!copied.ok && copied.why !== 'differs') return stopped(copied);

  let end = () => {};
  try {
    onProgress({waits: true});   // a running search ends first: said, or the window stands still
    if (!(await collected(phones))) return stopped({why: 'presses'});
    await settled();
    end = pause.begin();
    onStage('checking');
    await settled();
    const held = heldNow(storage, boards), checked = await copy({check: true});
    if (!checked.ok) return stopped(checked);
    if (claude().length) return inClaude();   // one started while we copied
    if (!(await writableLater(phones))) return stopped({why: 'presses'});   // one pressed during the check stays on our site and is written to the new home (lib/presses-before-move.js)
    return await switchAndCommit(storage, {id, account, from, checked, held, now, call, wait, stopped, log});
  } finally {
    end();   // first: whatever the deleting does, the app is not left paused
    try { fs.rmSync(storage.path(STILL), {recursive: true, force: true}); } catch { /* in use just then: the next pass deletes it */ }   // however it ended: it holds answers and recorded calls
  }
}

/** A move that ended or never was: the account drops its copy, asked again until it answers. -> finishMove's answer. */
async function dropCopy(storage, move, call) {
  // `over`: this computer is the home already; only a copy that never was one is dropped, so the account is asked whose it is first.
  const where = move.over ? await whereIs(call, storage, move.id) : 'open';
  if (where === 'unknown') return 'waiting';
  const said = where === 'open' ? await call(storage, 'drop', {moveId: move.id, lost: true}) : {ok: true};   // `lost`: after a new sign-in this is another device to the account, which waits seven days
  if (!said.ok && (said.status !== 409 || await whereIs(call, storage, move.id) !== 'gone')) return 'waiting';
  note(storage, !move.over && storage.settings().store === 'server' ? move.before : undefined);   // a way back that stopped: still on our servers
  return 'done';
}

/**
 * At every start and now and then: what has no answer yet is asked again. -> 'none' | 'done' | 'waiting' (no answer, signed out, or signed in with another account than the move's) | 'refused': the account will not take this move.
 * Refused, nothing is thrown away and nothing goes back to Notion by itself: this computer's copy holds everything, what was written since too, and the way back makes it the home.
 */
export async function finishMove(storage, {call: askSite = moveCall, log = appLog} = {}) {
  const call = tied(askSite);
  const move = standing(storage);
  if (move?.state === 'drop') return dropCopy(storage, move, call);
  if (move?.state !== 'commit') return 'none';
  const said = await call(storage, 'commit', {moveId: move.id, counts: move.counts});
  if (open(said)) return 'waiting';
  const needs = {401: 'signed out', 403: 'consent'}[said.status];   // signed in again, or a yes given again, the same commit can still go through
  if (needs) { note(storage, {...move, waiting: needs}); return 'waiting'; }
  const where = said.ok ? 'done' : await whereIs(call, storage, move.id);
  if (where === 'done') confirmed(storage);
  if (where === 'done' || where === 'unknown') return where === 'done' ? 'done' : 'waiting';
  log('store', 'the account refused a move this computer already uses', {why: refusedFor(said), where});
  note(storage, {...move, refused: refusedFor(said)});
  return 'refused';
}
