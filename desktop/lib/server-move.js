// Moves the person's home from Notion to the account's database on our servers in one go (owner, 1 Jan 2027; ONE-DATABASE.md). Offered only to an account our site says `whole` to: none today.
// Invariants: Notion stays the home until the engine found both sides the same AND the account took the commit; cut off anywhere before that, nothing changed and the next try goes on (same move id).
// Notion is only read, before and after. Everything of the person goes (owner, 1 Jan 2027: "Let's keep the data in one place"); only keys and sign-ins stay (data-sorted.js).
// A commit without an answer may have gone through: then this computer is on the account at once and its changes wait in the cache's queue (the site takes none before the commit), and finishMove() asks again.
// Guard: test/unit/main/server-move.test.js, tests/unit/stores/test_store_move_account.py.
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {filesThatGo, settingsThatGo} from './data-sorted.js';
import * as inFlight from './engine-runs-in-flight.js';
import {cannotMove, FOLDER, oneAtATime, pass, putInPlace} from './home-move.js';
import {addedBoards} from './hosted-search.js';
import {log as appLog} from './log.js';
import * as pause from './moving-pause.js';
import {rememberNotion} from './notion-after-move.js';
import * as pipelineRun from './pipeline-run.js';
import {collected, noPhones, stillWaiting} from './presses-before-move.js';
import {SITE} from './updater.js';
import {writePrivate} from './private-file.js';
import {agreedWhole} from './store-consent.js';   // an older yes says "Answers to private questions stay on this computer": with it nothing is sent
import {accountRows, bookAfterMove, plain} from './store/carry.js';
import {signedIn} from './store/device.js';
import {moveCall} from './store/move-calls.js';
import {cacheFolder} from './store/server.js';

const OWN = path.join(FOLDER, 'own.json');
const COMMIT_TRIES = 3, COMMIT_WAIT_MS = 2000, ROUNDS = 3;   // ROUNDS: how often a press on the iPhone during the last comparison starts that again

/** Whether this computer could move: signed in, and on Notion. The window asks our site too (lib/move-data-handlers.js): only an account it says `whole` to is offered it, and it says so to none yet. */
export const offered = storage => !!signedIn(storage).token && !cannotMove(storage);

/** Where a move stands: {id, to: 'server' | 'mac', state: 'copying' | 'commit' | 'drop' (the way back stopped: the account is to take changes again) | 'done', counts}, or null. */
export const standing = storage => storage.settings().serverMove || null;
/** Writes where the move stands (`undefined`: no move), with `more` settings in the same save, so the store and the move never disagree. Throws when settings.json cannot be written. */
export const note = (storage, serverMove, more = {}) => storage.saveSettings({serverMove, ...more});

/** What lies only in the app's folder and goes too, as the engine reads it (src/stores/move_own.py). */
function writeOwn(storage, boards) {
  const {files, unsorted, unread} = filesThatGo(storage.dir);
  if (unread.length) throw new Error(`${unread.length} file(s) or folder(s) could not be read`);   // the move must not call itself whole
  const settings = {...accountRows(storage, boards), preferences: settingsThatGo(storage.settings())};
  fs.mkdirSync(storage.path(FOLDER), {recursive: true});
  writePrivate(storage.path(OWN), JSON.stringify({root: storage.dir, files: files.map(file => file.name), settings: Object.fromEntries(Object.entries(settings).map(([id, data]) => [id, plain(data)]))}));
  return unsorted.length;
}

/** What this computer's engine needs to reach the account for this move; the app's own runs are still on Notion. */
function envFor(storage, moveId) {
  const {token, account} = signedIn(storage);
  return {JOBADABRA_SITE: SITE, JOBADABRA_DEVICE_TOKEN: token, JOBADABRA_ACCOUNT_ID: account, JOBADABRA_MOVE: moveId};
}

/** Why the account did not let the move begin. */
export const refusedFor = ({status, why, error}) => (status === 0 ? 'stopped' : status === 401 ? 'signed out' : status === 403 ? 'consent' : why || error || 'stopped');

/** Asks for the commit, a few times while nothing answers. */
export async function commit(call, storage, {id, counts}, wait) {
  let said;
  for (let at = 0; at < COMMIT_TRIES; at++) {
    if (at) await wait(COMMIT_WAIT_MS);
    said = await call(storage, 'commit', {moveId: id, counts});
    if (said.ok || said.status) break;
  }
  return said;
}

/** Notion → our servers. See moveOnce. */
export const moveToOurServers = (...given) => oneAtATime(() => moveOnce(...given));

/**
 * `onStage('copying' | 'checking')`, `onProgress({entity, done, total})`: as home-move.js. -> {ok: true, counts, joined, left}, or {ok: false, reason, files}: `files` too big to go.
 */
async function moveOnce(storage, {run = pipelineRun.run, call = moveCall, boardsOf = addedBoards, phones = noPhones, onProgress = () => {}, onStage = () => {}, settled = inFlight.settled, log = appLog,
  now = new Date(), wait = ms => new Promise(done => setTimeout(done, ms))} = {}) {
  const reason = cannotMove(storage);
  if (reason) return {ok: false, reason};
  if (!agreedWhole(storage)) return {ok: false, reason: 'consent'};
  const id = standing(storage)?.state === 'copying' && standing(storage).to === 'server' ? standing(storage).id : randomUUID();
  const stopped = answer => { log('store', 'move to the account stopped', {why: answer.why}); return {ok: false, reason: answer.why, ...(answer.files && {files: answer.files})}; };
  log('store', 'move to the account started', {});
  onStage('copying');
  note(storage, {id, to: 'server', state: 'copying'});
  const began = await call(storage, 'begin', {moveId: id, to: 'server'});
  if (!began.ok) return stopped({why: refusedFor(began)});

  const boards = await boardsOf(storage);   // through the engine, so before the pause, which holds every other run
  const copy = () => {
    const env = envFor(storage, id);
    const unsorted = writeOwn(storage, boards);
    if (unsorted) log('store', 'files nobody sorted stay here', {count: unsorted});
    return pass(storage, run, onProgress, {to: 'server', own: storage.path(OWN), env});
  };
  const copied = await copy();
  if (!copied.ok && copied.why !== 'differs') return stopped(copied);

  let end = () => {}, checked, waiting = 'some';
  try {
    for (let round = 0; waiting === 'some'; round++) {
      if (round === ROUNDS || !(await collected(phones))) return stopped({why: 'presses'});
      await settled();
      end = pause.begin();
      onStage('checking');
      await settled();
      checked = await copy();
      if (!checked.ok) return stopped(checked);
      waiting = await stillWaiting(phones);
      if (waiting === 'unknown') return stopped({why: 'presses'});
      if (waiting === 'some') { end(); end = () => {}; }   // written only outside the pause
    }
    // Switched first, then committed: cut off in between, this computer asks for the commit again and never goes on writing to Notion beside an account that already took over.
    const place = path.relative(storage.dir, cacheFolder(storage, signedIn(storage).account));
    const backup = putInPlace(storage, now, [[path.join(FOLDER, path.relative('data', place)), place]]);
    note(storage, {id, to: 'server', state: 'commit', counts: checked.held}, {store: 'server', storeMovedAt: now.toISOString(), storeArchive: backup || undefined});
    const said = await commit(call, storage, standing(storage), wait);
    if (!said.ok && said.status) {   // the account says no: back on Notion at once; the pause still held every write
      note(storage, {id, to: 'server', state: 'copying'}, {store: 'notion', storeMovedAt: undefined, storeArchive: undefined});
      return stopped({why: refusedFor(said)});
    }
    if (said.ok) note(storage, {...standing(storage), state: 'done'});
    rememberNotion(storage, storage.path(FOLDER));
    bookAfterMove(storage, cacheFolder(storage, signedIn(storage).account), boards);
    fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});
    log('store', 'moved to the account', {...checked.counts, joined: checked.joined.length, left: checked.left.length, answered: said.ok});
    return {ok: true, counts: checked.counts, joined: checked.joined, left: checked.left};
  } finally { end(); }
}

/** At every start and now and then: a commit without an answer is asked for again. -> 'none' | 'done' | 'waiting' | 'refused' (nothing is thrown away: this computer's cache holds everything whole). */
export async function finishMove(storage, {call = moveCall, log = appLog} = {}) {
  const move = standing(storage);
  if (move?.state === 'drop') {
    const said = await call(storage, 'drop', {moveId: move.id});
    if (!said.ok && !said.status) return 'waiting';
    note(storage, undefined);
    return 'done';
  }
  if (move?.state !== 'commit') return 'none';
  const said = await call(storage, 'commit', {moveId: move.id, counts: move.counts});
  if (!said.ok && !said.status) return 'waiting';
  if (said.ok) note(storage, {...move, state: 'done'});
  else log('store', 'the account refused a move this computer already uses', {why: refusedFor(said)});
  return said.ok ? 'done' : 'refused';
}
