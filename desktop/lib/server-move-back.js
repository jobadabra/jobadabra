// The way back: the account's database on our servers → this computer (lib/server-move.js is the way there; ONE-DATABASE.md). Its window is the move's (renderer/move-data.js), offered as offeredBack says.
// Invariants: the account stays the home until the engine found both sides the same with the account taking no change from anybody (begin to:'mac'); stopped before that, the account takes changes again (drop).
// Nothing on the account is deleted here: that is a call of its own, later. This computer's older files go to a backup folder.
// Guard: test/unit/main/server-move-back.test.js, tests/unit/stores/test_store_move_account.py.
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import * as inFlight from './engine-runs-in-flight.js';
import {FOLDER, oneAtATime, pass, putInPlace} from './home-move.js';
import {log as appLog} from './log.js';
import * as pause from './moving-pause.js';
import * as pipelineRun from './pipeline-run.js';
import {commit, finishMove, note, refusedFor, sameAccount, standing, tied} from './server-move.js';
import {bringFiles} from './store/bring-files.js';
import {noteMoveBack} from './store-push.js';
import {carry} from './store/carry.js';
import {signedIn} from './store/device.js';
import * as engine from './store/engine.js';
import {moveCall} from './store/move-calls.js';
import {cacheFolder} from './store/server.js';

// Why (2 Jan 2027, a full-size rehearsal): the way back reads long before it has a move id, so the engine gave up at the first "too many" of the site's per-minute limit.
const PATIENT = {JOBADABRA_PATIENT: '1'}, BEGIN_TRIES = 3, BEGIN_WAIT_MS = 30_000;
/** `run` with each engine run marked to wait out the site's limit (src/stores/site_http.py). */
const patient = run => (storage, args, line, env, options) => run(storage, args, line, {...env, ...PATIENT}, options);

/** Whether the window may offer the way back: signed in, and on our servers. */
export const offeredBack = storage => storage.settings().store === 'server' && !!signedIn(storage).token;

/** The person's own files and search settings, level with the account, and then what this computer lacks. -> {failed: [{name, error}]} */
export async function levelWithAccount(storage, {call = engine.call} = {}) {
  const {failed} = await carry(storage, {call, cache: cacheFolder(storage, signedIn(storage).account)});
  return {failed: [...failed, ...(await bringFiles(storage, {call})).failed]};
}

/** Our servers → this computer. See backOnce. */
export const moveBackToThisComputer = (...given) => oneAtATime(() => backOnce(...given));

/**
 * The way out of a move the account refused for good: it never was the home, so this computer's own copy, with what still waits in it, becomes it. Nothing is asked of the account before that;
 * then its half of the move is dropped, if it says that it still holds this very one (finishMove `over`).
 */
async function fromThisCopy(storage, {run, call, onProgress, onStage, settled, log, now}) {
  onStage('copying');
  onProgress({waits: true});
  await settled();
  const end = pause.begin();
  try {
    onStage('checking');
    await settled();
    const checked = await pass(storage, run, onProgress, {from: 'cache', to: 'sqlite', env: {JOBADABRA_HOME_ACCOUNT: standing(storage).account || ''}});
    if (!checked.ok) { log('store', 'the way back from this copy stopped', {why: checked.why}); return {ok: false, reason: checked.why}; }
    if (!sameAccount(storage)) return {ok: false, reason: 'account'};
    const backup = putInPlace(storage, now, checked);
    note(storage, {...standing(storage), state: 'drop', over: true, refused: undefined, waiting: undefined}, {store: 'sqlite', storeMovedAt: now.toISOString(), storeArchive: backup || undefined});
    await finishMove(storage, {call, log});
    fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});
    log('store', 'moved back from this copy', {...checked.counts, left: checked.left.length});
    return {ok: true, counts: checked.counts, left: checked.left, backup};
  } finally { end(); }
}

/** `onStage`, `onProgress`: as home-move.js. `level`: brings the CV, letters, calls and search settings of the account here first. -> {ok: true, counts, left, backup} or {ok: false, reason}. */
async function backOnce(storage, {run = pipelineRun.run, call = moveCall, level = given => levelWithAccount(given, {call: (s, entity, method, args) => engine.call(s, entity, method, args, {run: patient(run)})}), onProgress = () => {}, onStage = () => {}, settled = inFlight.settled, log = appLog, now = new Date(),
  wait = ms => new Promise(done => setTimeout(done, ms))} = {}) {
  if (storage.settings().store !== 'server') return {ok: false, reason: 'not on our servers'};
  const {account} = signedIn(storage);
  if (['commit', 'drop'].includes(standing(storage)?.state)) {   // the move there, or an earlier way back, is not over
    if (!sameAccount(storage)) return {ok: false, reason: 'account'};
    const over = await finishMove(storage, {call, log});
    if (over === 'refused') return fromThisCopy(storage, {run, call, onProgress, onStage, settled, log, now});
    if (over !== 'done') return {ok: false, reason: standing(storage).waiting || 'stopped'};
  }
  const id = randomUUID(), copy = async (env = {}) => (sameAccount(storage, account) ? pass(storage, run, onProgress, {from: 'server', to: 'sqlite', env: {...PATIENT, JOBADABRA_HOME_ACCOUNT: account, ...env}}) : {ok: false, why: 'account'});
  const stopped = answer => { log('store', 'the way back stopped', {why: answer.why}); return {ok: false, reason: answer.why}; };
  onStage('copying');
  if ((await level(storage)).failed.length) return stopped({why: 'files'});   // one of them may be on the account alone
  const copied = await copy();   // the account still takes changes: the long part, while the person works
  if (!copied.ok && copied.why !== 'differs') return stopped(copied);

  onProgress({waits: true});
  await settled();
  const end = pause.begin();
  try {
    onStage('checking');
    await settled();
    if (!sameAccount(storage, account)) return stopped({why: 'account'});
    note(storage, {id, account, to: 'mac', state: 'drop', before: standing(storage)});   // `before`: the move there, back in its place if this stops (lib/notion-sent-look.js). First: cut off from here on, the next start opens the account again
    let began = await tied(call)(storage, 'begin', {moveId: id, to: 'mac'});
    // The reading just done may have used up this minute's requests: the site's "later" is waited out, a few times, not taken for a no.
    for (let n = 0; n < BEGIN_TRIES && began.status === 429; n++) { await wait(BEGIN_WAIT_MS); began = await tied(call)(storage, 'begin', {moveId: id, to: 'mac'}); }
    let checked = began.ok ? await copy({JOBADABRA_MOVE: id}) : {ok: false, why: refusedFor(began)};
    if (!sameAccount(storage)) checked = {ok: false, why: 'account'};
    if (!checked.ok) { await finishMove(storage, {call, log}); return stopped(checked); }
    const backup = putInPlace(storage, now, checked);
    note(storage, {id, account, to: 'mac', state: 'commit', counts: checked.held}, {store: 'sqlite', storeMovedAt: now.toISOString(), storeArchive: backup || undefined});
    noteMoveBack(storage);
    const said = await commit(call, storage, standing(storage), wait);
    if (said.ok) note(storage, {...standing(storage), state: 'done'});
    else if (said.status) log('store', 'the account did not end the way back', {why: refusedFor(said)});   // everything is here whole; it takes no change until it is asked again
    fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});
    log('store', 'moved back', {...checked.counts, left: checked.left.length, answered: said.ok});
    return {ok: true, counts: checked.counts, left: checked.left, backup};
  } finally { end(); }
}
