// "Moving your data" (renderer/move-data.js): what the window asks. Offered only where lib/server-move.js offered() says so; the demo never offers it. Guard: test/unit/main/server-move.test.js.
import fs from 'node:fs';
import {dropStoppedMove, stopped} from './drop-stopped-move.js';
import {moveStory} from './move-story.js';
import * as pause from './moving-pause.js';
import {AHEAD} from './home-move.js';
import {notionChanges} from './notion-after-move.js';
import {checkedByHand, lookForSent, shownHolds} from './notion-sent-look.js';
import * as pipelineRun from './pipeline-run.js';
import {WHOLE_WORDS, agreedWhole, consentState, give} from './store-consent.js';
import {moveBackToThisComputer, offeredBack} from './server-move-back.js';
import {finishMove, moveToOurServers, noticeOf, offered, sourceOf, standing} from './server-move.js';

const AGAIN_MS = 10 * 60 * 1000;

/** Registers moveData -> {offered, back, ask, now: {state, since, story}, notionChanged} (`back`: on our servers, so the move is the way back to this computer; `ask`: they have not agreed yet that everything goes; not offered while our site does not take that yes), moveDataAgree -> {ok} (the yes, kept by our site first) moveDataStart -> the move's answer (`cancel`: it stopped while copying and can be cancelled) and moveDataCancel -> {ok}; tells the window each step as `moveData`. Asks for an unanswered commit at the start and every ten minutes. */
export function registerMoveData({DEMO, ipcMain, storage, toWindow, phones, move = moveToOurServers, back = moveBackToThisComputer, finish = finishMove, changes = notionChanges, sent = (storage, more) => lookForSent(storage, {run: pipelineRun.run, ...more}), consent = {agreedWhole, consentState, give}, every = setInterval, clock = Date.now}) {
  pause.movedWhen(() => storage.settings().store === 'server');
  let now = null;   // while it runs
  const tell = more => { now = {...now, ...more}; toWindow('moveData', now); };
  const at = () => now || (standing(storage)?.state === 'copying' ? {state: 'stopped', cancel: !!stopped(storage)} : {state: 'start'});   // begun before and not running: it stopped
  // Why (3 Jan 2027): "You can now remove Jobadabra in Notion" stayed up to a day after the person had done it. Not waited for: the row is drawn again if the answer changed.
  let looking = false;
  const lookAgain = said => {
    if (looking) return;
    looking = true;
    void Promise.resolve(changes(storage, {opened: true})).then(() => { if (standing(storage)?.notionChanged !== said) toWindow('moveData', {looked: true}); }).catch(() => {}).finally(() => { looking = false; });
  };
  ipcMain.handle('sendHold', () => ({reasons: DEMO ? [] : shownHolds(storage)}));
  ipcMain.handle('sendHoldChecked', (_, what) => { if (!DEMO) checkedByHand(storage, what); return {ok: true}; });
  ipcMain.handle('moveDataRunning', () => !!now);   // nothing asked of our site (pages/store-kept.js reads it at every drawing)
  ipcMain.handle('moveData', async () => {
    if (!DEMO && !now && standing(storage)?.waiting) await finish(storage).catch(() => {});   // signed in again since: ask now, not in ten minutes
    const moved = standing(storage), after = !DEMO && moved?.state === 'done' && moved.to === 'server';   // notionChanged absent: not after a move, or no check tried yet; null: the newest check failed
    if (after) lookAgain(moved.notionChanged);
    const none = {offered: false, ...(after && moved.notionChanged !== undefined && {notionChanged: moved.notionChanged, sentSeen: !!(moved.sentLookedAt || moved.sentCheckedAt)}), notice: DEMO ? '' : noticeOf(storage)};
    if (!DEMO && (now?.back || (!now && offeredBack(storage)))) return {...none, offered: true, back: true, ask: false, now: now || {state: 'start'}};
    // Why (2 Jan 2027): a move stopped while copying keeps our site refusing the iPhone and the copy, so Cancel is there whatever else is switched on.
    const cancelOnly = !DEMO && !now && stopped(storage) ? {...none, offered: true, ask: false, now: {state: 'stopped', cancel: true, only: true}} : none;
    if (DEMO || !(now || offered(storage))) return cancelOnly;
    const takes = now ? false : (await consent.consentState(storage)).whole, ask = !now && !consent.agreedWhole(storage);
    return ask && !takes ? cancelOnly : {offered: true, ask, now: at(), ...(sourceOf(storage) === 'sqlite' && {local: true})};
  });
  ipcMain.handle('moveDataAgree', async () => {
    const again = standing(storage)?.waiting === 'consent';   // the move is half done and our site asks for the yes again
    if (DEMO || !(again || offered(storage))) return {ok: false};
    const {ok} = await consent.give(storage, {version: WHOLE_WORDS});
    if (ok && again) await finish(storage);
    return {ok};
  });
  ipcMain.handle('moveDataStart', async () => {
    const home = offeredBack(storage);
    if (DEMO || now || !(home || offered(storage))) return {ok: false, reason: 'not offered'};
    const story = moveStory({clock}), heard = more => tell({...more, story: story.now()});
    now = {state: 'copying', since: clock(), story: story.now(), ...(home ? {back: true} : {})};
    try {
      const answer = await (home ? back : move)(storage, {phones, onStage: state => { story.stage(state); heard({state}); }, onProgress: step => { story.step(step); heard(); }});
      if (!home && answer.ok) await sent(storage, {phones}).catch(() => {});   // the iPhone's presses, then Notion: automatic sending waits for both
      return !home && !answer.ok && stopped(storage) ? {...answer, cancel: true} : answer;
    } finally { now = null; }
  });
  ipcMain.handle('moveDataCancel', async () => {
    const ok = !DEMO && !now && !!stopped(storage) && !await dropStoppedMove(storage);
    if (ok) fs.rmSync(storage.path(AHEAD), {recursive: true, force: true});   // cancelled: nothing read for the move stays
    return {ok};
  });
  if (DEMO) return;
  const ask = () => { if (!pause.moving()) void finish(storage).then(done => { if (done === 'done') toWindow('moveData', {confirmed: true}); }).then(() => sent(storage, {phones})).then(() => changes(storage)).catch(() => {}); };   // not beside a move's own commit
  ask();
  every(ask, AGAIN_MS)?.unref?.();
}
