// Moves the person's home from Notion to this computer (src/stores/move.py copies and compares; ONE-DATABASE.md, owner 1 Jan 2027). Not offered on any screen yet.
// Invariants: the store switches only after a whole comparison found both sides the same, with nothing running that could still write to Notion; anything else (no internet, the app closed, a
// difference) leaves Notion the home and changes nothing there. Notion is only read, before and after. This computer's older files go to a backup folder, never deleted.
// The copy is filled in data/moving-home first and put in place at the end, so a half one is never what the app opens; the next try goes on from it.
// Guards: test/unit/main/home-move.test.js, integration/store/home-move-notion.test.mjs (the real engine against the Notion stand-in).
import fs from 'node:fs';
import path from 'node:path';
import * as inFlight from './engine-runs-in-flight.js';
import {log as appLog} from './log.js';
import * as pause from './moving-pause.js';
import * as notionGate from './notion-gate.js';
import * as pipelineRun from './pipeline-run.js';
import {TEXT_FILES} from './store/text-files.js';

export const AHEAD = path.join('data', 'moving-ahead');   // what was read of Notion before the move (src/stores/move_ahead.py): its own folder, never a half move
export const FOLDER = path.join('data', 'moving-home');   // data/… beside what it replaces: the same disk, so putting it in place is a rename
const DATABASE = ['tracker.sqlite', 'tracker.sqlite-wal', 'tracker.sqlite-shm', 'files'];
const TEXTS = ['profile', 'answers', 'knowledge'];   // the engine's (src/stores/base.py TEXTS); the portrait stays where it is
const STEP = /^(again (?:\d+ )?)?(moving|reading|sending) (\w+) (\d+)\/(\d+)$/;   // words-ok: our own engine's progress lines, no page's words. src/stores/move.py _print_step; `reading` with a total of 0: how many there are is not known yet
const RESULT = /^result (\w+) (\d+) (\d+)$/;   // the check's: how many of a part were compared, and how many differed
const ALIVE = 'working';   // src/sign_of_life.py: a request was answered, whatever the counts say
const stamp = now => now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);

/** Why the data cannot move to this computer now, '' when it can. 'cloud': runs away from this computer need Notion (their own GitHub, the Telegram helper); they keep today's way for now. */
export function cannotMove(storage) {
  const settings = storage.settings();
  if (!notionGate.notionInUse(storage)) return 'not there';
  return settings.cloud?.repo || settings.telegramCloud ? 'cloud' : '';
}

/** One copy and comparison `from` a store `to` another. `own`: a file that says what of the app's folder goes too; `env`: for this run. `ahead`: the folder of a reading made before the move. `rounds`: how many comparisons at most (0: the engine's own). -> the engine's answer, or {ok: false, why: 'stopped'} when it gave none. */
export async function pass(storage, run, onProgress, {from = 'notion', to = 'sqlite', own = '', env = {}, ahead = '', rounds = 0, check = false, strays = pipelineRun.endStrays} = {}) {
  const args = ['src.stores.move', '--from', from, '--to', to, '--folder', storage.path(FOLDER), ...(own ? ['--own', own] : []), ...(ahead ? ['--ahead', ahead] : []), ...(rounds ? ['--rounds', String(rounds)] : []), ...(check ? ['--check'] : [])];
  // What stays behind and the joined jobs are named in the answer: the person's data, so it goes to no log (privateOutput), and the progress is read from it here.
  let rest = '';
  const onText = text => {
    const lines = (rest + text).split(/\r?\n/);
    rest = lines.pop();   // a line may come in two pieces
    for (const line of lines) {
      const step = STEP.exec(line.trim()), result = RESULT.exec(line.trim());
      if (step) onProgress({entity: step[3], done: Number(step[4]), total: Number(step[5]), ...(step[2] !== 'moving' && {[step[2]]: true}), ...(step[1] && {again: true})});
      else if (result) onProgress({entity: result[1], checked: Number(result[2]), changed: Number(result[3])});
      else if (line.trim() === ALIVE) onProgress({alive: true});
    }
  };
  if (!await strays(storage)) return {ok: false, why: 'stopped'};   // what an earlier start left writing would be missed by this reading
  try {
    // Why (2 Jan 2027): the app alone died (a crash, a kill) and this engine went on for 87 s beside the next start, free to write after the move. Its input is a pipe the app
    // holds open and never writes (lib/pipeline-run.js): the app's end closes it and the engine leaves at once (src/stores/move.py). A sleeping computer closes nothing.
    const {code, stdout} = await run(storage, args, undefined, {...env, JOBADABRA_ENDS_WITH_APP: '1'}, {privateOutput: true, ofTheMove: true, onText});
    const answer = JSON.parse(String(stdout || '').trim().split('\n').pop());
    if (typeof answer?.ok === 'boolean' && answer.ok === (code === 0)) return answer;
  } catch {}
  return {ok: false, why: 'stopped'};
}

const HOME = [...DATABASE.map(name => [path.join(FOLDER, name), path.join('data', name)]), ...TEXTS.map(name => [path.join(FOLDER, 'texts', `${name}.md`), TEXT_FILES[name]])];
/** The filled folder takes its place (`pairs` of [filled, place]); what lay there before goes to the backup folder first. Throws, with nothing touched, unless `checked` is a comparison (pass) that found
 * both sides the same; the engine gives none for an empty copy while a home on this computer holds records ('empty', src/stores/move_account.py). -> the backup folder, '' when there was nothing. */
export function putInPlace(storage, now, checked, pairs = HOME) {
  if (checked?.ok !== true) throw new Error('only a whole copy takes the place of a home');
  const backup = storage.path(path.join('backup', `before-the-move-${stamp(now)}`));
  let kept = '';
  for (const [, place] of pairs) {
    if (!fs.existsSync(storage.path(place))) continue;
    kept = backup;
    fs.mkdirSync(path.dirname(path.join(backup, place)), {recursive: true});
    fs.renameSync(storage.path(place), path.join(backup, place));
  }
  for (const [from, place] of pairs) {
    if (!fs.existsSync(storage.path(from))) continue;
    fs.mkdirSync(path.dirname(storage.path(place)), {recursive: true});
    fs.renameSync(storage.path(from), storage.path(place));
  }
  return kept;
}

let under = null, doing = '';
/** One at a time: a second press of the same `kind` waits for the first and gets its answer; another kind (the drop of a half move) runs after it. */
export function oneAtATime(work, kind = 'move') {
  if (under) return doing === kind ? under : under.catch(() => {}).then(() => oneAtATime(work, kind));
  doing = kind;
  return (under = work().finally(() => { under = null; }));
}
/** Whether a move is running, in either direction, from its press to its answer: the copying too, not only the pause. */
export const running = () => !!under;
/** Notion → this computer. See moveOnce. */
export const moveToThisComputer = (...call) => oneAtATime(() => moveOnce(...call));

/**
 * `onStage('copying' | 'checking')`: the first copy runs while the app works on; only the last comparison needs the pause.
 * -> {ok: true, counts, joined, left, backup}: `joined` jobs that were there more than once, `left` what this store has no place for (it stays where it was), each named; or {ok: false, reason}.
 */
async function moveOnce(storage, {run = pipelineRun.run, onProgress = () => {}, onStage = () => {}, settled = inFlight.settled, log = appLog, now = new Date()} = {}) {
  const reason = cannotMove(storage);
  if (reason) return {ok: false, reason};
  const stopped = answer => { log('store', 'move home stopped', {to: 'sqlite', why: answer.why}); return {ok: false, reason: answer.why}; };
  log('store', 'move home started', {to: 'sqlite'});
  onStage('copying');
  const copied = await pass(storage, run, onProgress);
  if (!copied.ok && copied.why !== 'differs') return stopped(copied);   // 'differs': something kept changing; the pass below runs while nothing does
  onProgress({waits: true});
  await settled();   // a search may take a while: it ends before the pause begins
  const end = pause.begin();
  try {
    onStage('checking');
    await settled();   // what started in between
    const checked = await pass(storage, run, onProgress);
    if (!checked.ok) return stopped(checked);
    const backup = putInPlace(storage, now, checked);
    storage.saveSettings({store: 'sqlite', storeMovedAt: now.toISOString(), storeArchive: backup || undefined});
    fs.rmSync(storage.path(FOLDER), {recursive: true, force: true});   // empty but for its marker
    log('store', 'moved home', {to: 'sqlite', ...checked.counts, joined: checked.joined.length, left: checked.left.length});
    return {ok: true, counts: checked.counts, joined: checked.joined, left: checked.left, backup};
  } finally { end(); }
}
