// "Moving your data" (renderer/move-data.js): what the window asks. Offered only where lib/server-move.js offered() says so; the demo never offers it. Guard: test/unit/main/server-move.test.js.
import * as pause from './moving-pause.js';
import {notionChanges} from './notion-after-move.js';
import {WHOLE_WORDS, agreedWhole, consentState, give} from './store-consent.js';
import {moveBackToThisComputer, offeredBack} from './server-move-back.js';
import {finishMove, moveToOurServers, noticeOf, offered, standing} from './server-move.js';

const AGAIN_MS = 10 * 60 * 1000;

/** Registers moveData -> {offered, back, ask, now: {state, step}, notionChanged} (`back`: on our servers, so the move is the way back to this computer; `ask`: they have not agreed yet that everything goes; not offered while our site does not take that yes), moveDataAgree -> {ok} (the yes, kept by our site first) and moveDataStart -> the move's answer; tells the window each step as `moveData`. Asks for an unanswered commit at the start and every ten minutes. */
export function registerMoveData({DEMO, ipcMain, storage, toWindow, phones, move = moveToOurServers, back = moveBackToThisComputer, finish = finishMove, changes = notionChanges, consent = {agreedWhole, consentState, give}, every = setInterval}) {
  let now = null;   // while it runs
  const tell = more => { now = {...now, ...more}; toWindow('moveData', now); };
  const at = () => now || {state: standing(storage)?.state === 'copying' ? 'stopped' : 'start'};   // begun before and not running: it stopped
  ipcMain.handle('moveData', async () => {
    if (!DEMO && !now && standing(storage)?.waiting) await finish(storage).catch(() => {});   // signed in again since: ask now, not in ten minutes
    const none = {offered: false, notionChanged: DEMO ? 0 : storage.settings().serverMove?.notionChanged || 0, notice: DEMO ? '' : noticeOf(storage)};
    if (!DEMO && (now?.back || (!now && offeredBack(storage)))) return {...none, offered: true, back: true, ask: false, now: now || {state: 'start'}};
    if (DEMO || !(now || offered(storage))) return none;
    const takes = now ? false : (await consent.consentState(storage)).whole, ask = !now && !consent.agreedWhole(storage);
    return ask && !takes ? none : {offered: true, ask, now: at()};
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
    now = {state: 'copying', ...(home ? {back: true} : {})};
    try { return await (home ? back : move)(storage, {phones, onStage: state => tell({state, step: null}), onProgress: step => tell({step})}); } finally { now = null; }
  });
  if (DEMO) return;
  const ask = () => { if (!pause.moving()) void finish(storage).then(() => changes(storage)).catch(() => {}); };   // not beside a move's own commit
  ask();
  every(ask, AGAIN_MS)?.unref?.();
}
