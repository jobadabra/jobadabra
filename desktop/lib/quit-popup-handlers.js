// The app's own quit pop-up, main side (owner, 13 Dec 2026: "switch from system popup to our app custom popup"): what it lists, and the one channel between lib/lifecycle.js and the window (renderer/pages/quit-popup.js).
// Invariants: a quit never waits for the window: none that lives, or one that has not drawn the pop-up within DRAWN_MS of its load (LOAD_MS at most), gives 'native' and lifecycle shows the system box; the channel takes only the fixed words below, only from
// the app's own window and only for the pop-up that is open now. Guard: test/guards/safety/quit-popup.test.js.
import '../i18n/quit-popup.js';
import {criticalLabel, taskLabel} from '../i18n/quit-labels.js';
import {t} from '../i18n/quit-popup.js';
import * as alwaysOn from './quit-always-on.js';
import {startsAgain, startsOver} from './quit-kinds.js';

export const DRAWN_MS = 2000, LOAD_MS = 8000, FRESH_MS = 1000;
const ANSWERS = new Set(['keep', 'quit', 'done', 'stop']);   // stop: every application ended for good, then the quit (lib/stop-before-quit.js)
const SHOWN = 4;
const word = (key, values) => t(`quitPopup.${key}`, values);

/** What a quit stops, one row per thing: {title, note, waits, names?, goesOn?, server?}. `goesOn`: it continues at the next start instead. `server`: our servers go on with it (`taken`: those applications, lib/cloud-quit.js). `names`: the note says which tasks, so it stays while the app waits. `onPage`: sent, and waiting for the person on a page that closes; its row's `onPage` is how many. `waits`: "Quit when done" can wait for it (forms being filled it never waited for). Important work (an export, a Notion move) comes first. */
export function rowsOf({busy = null, queue = [], sessions = [], important = [], taken = [], onPage = [], taskName, label}) {
  const names = list => [...new Set(list)].slice(0, SHOWN).join(', ') + (new Set(list).size > SHOWN ? '…' : '');
  const rows = important.map(what => ({title: criticalLabel(what), note: word(startsAgain(what) ? 'againNote' : startsOver(what) ? 'lostNote' : 'halfNote'), waits: true}));
  if (busy) rows.push({title: taskLabel(busy.kind, taskName), note: word((busy.kind || 'search') === 'search' ? 'searchNote' : 'taskNote'), waits: true});
  if (queue.length) rows.push({title: word('waiting', {count: queue.length}), note: names(queue.map(job => taskLabel(job.kind, taskName))), waits: true, names: true});
  if (onPage.length) rows.push({title: word('onPage', {count: onPage.length}), note: word('onPageNote', {names: names(onPage.map(label))}), waits: false, onPage: onPage.length});   // lost with its page (lib/quit-on-page.js)
  // Why (19 Dec 2026, owner: "Yes, always continue (Recommended)"): the hidden browser's applications go on at the next start (lib/background-continue.js), so they are not listed under "this stops"; those our servers take (`taken`, 23 Dec 2026, A265) have a row of their own.
  const hidden = sessions.filter(session => session.background && !taken.includes(session)), auto = hidden.some(session => session.background.mode === 'auto');
  if (taken.length) rows.push({title: word('filling', {count: taken.length}), note: word('onServersNote', {names: names(taken.map(label))}), waits: false, server: true});
  for (const [note, some, more] of [[auto ? 'goesOnAutoNote' : 'goesOnNote', hidden, {goesOn: true}], ['chromeNote', sessions.filter(session => !session.background), {}]])
    if (some.length) rows.push({title: word('filling', {count: some.length}), note: word(note, {names: names(some.map(label))}) + (more.goesOn ? ` ${word('awayNote')}` : ''), waits: false, ...more});
  return rows;
}

/** Whether the window can show a pop-up now (lib/own-popup-handlers.js asks too). */
export const usable = window => {
  try { return !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized() && !window.webContents.isDestroyed() && !window.webContents.isCrashed(); } catch { return false; }
};

/** Whether the window has a page that can draw (it may still be on its way to the screen: lifecycle brings it forward first). */
const alive = window => {
  try { return !!window && !window.isDestroyed() && !window.webContents.isDestroyed() && !window.webContents.isCrashed(); } catch { return false; }
};
/** Resolves when the page is there: at once, or when a load under way has finished (`ms` at most). */
export const loaded = (contents, ms) => (contents.isLoading?.() ? new Promise(resolve => { const timer = setTimeout(resolve, ms); contents.once('did-finish-load', () => { clearTimeout(timer); resolve(); }); }) : Promise.resolve());

/** `helps`: Always on does some of this work too (lib/quit-kinds.js); else the pop-up says nothing about it.
 *  deps: {ipcMain, getWindow, toWindow, storage() -> the store, log}. -> {ask({rows, helps}, onAnswer) -> false when no window can show it, tell(state) -> whether the open pop-up took it, close(), open()}.
 *  onAnswer gets 'keep' | 'quit' | 'stop' | 'done' | 'native'; after 'done' the pop-up stays open and a later 'keep' or 'quit' comes the same way. */
export function createQuitPopup({ipcMain, getWindow, toWindow, storage, log = () => {}, drawnMs = DRAWN_MS, freshMs = FRESH_MS, always = alwaysOn}) {
  let now = null, last = 0;
  const end = () => { const was = now; now = null; clearTimeout(was?.timer); clearInterval(was?.watch); return was; };
  // A239: work goes on and ends while the question is open, so its rows are read again and sent when they changed.
  const watch = (mine, rows, fresh) => {
    let shown = JSON.stringify(rows);
    mine.watch = setInterval(() => {
      if (now !== mine) return;
      try {
        const next = fresh(), said = JSON.stringify(next);
        if (said === shown) return;
        shown = said; toWindow('quitPopup', {id: mine.id, state: {name: 'rows', rows: next}});
      } catch (error) { log('window', `quit pop-up rows not read again: ${error.message}`); clearInterval(mine.watch); }
    }, freshMs);
    mine.watch.unref?.();
  };
  const answer = said => {
    const asked = now;
    if (said !== 'done') end();
    log('window', 'quit decision', {choice: said, popup: true});
    asked.onAnswer(said);
  };
  const fallBack = mine => { if (now !== mine) return; toWindow('quitPopup', null); log('window', 'quit pop-up not drawn in time: the system box'); end().onAnswer('native'); };
  ipcMain.handle('quitPopup', async (event, given) => {
    const {id, said, email} = given || {};
    if (!now || id !== now.id || event.sender !== getWindow()?.webContents) return {ok: false};
    if (said === 'drawn') { clearTimeout(now.timer); return {ok: true}; }
    if (ANSWERS.has(said)) { answer(said); return {ok: true}; }
    if (said === 'turning') { always.asked(storage(), typeof email === 'string' ? email.trim().slice(0, 254) : ''); return {ok: true}; }
    if (said === 'settled') { always.answered(storage()); return {ok: true}; }
    if (said === 'check') { const state = await always.check(storage()); if (state.known && state.on) always.answered(storage()); return {ok: true, ...state}; }
    return {ok: false};
  });
  return {
    open: () => !!now,
    ask({rows, helps, fresh, ready = null}, onAnswer) {
      if (!alive(getWindow())) return false;
      const mine = now = {id: `quit-${++last}`, onAnswer};
      loaded(getWindow().webContents, LOAD_MS).then(() => { if (now === mine) { mine.timer = setTimeout(fallBack, drawnMs, mine); return helps ? always.offerNow(storage()) : {kind: ''}; } return {kind: ''}; })
        .catch(() => ({kind: ''}))
        .then(async offer => { await ready; return offer; })   // the site's word on what our servers take (lib/cloud-quit.js serversTake: bounded, never throws)
        .then(offer => {
          if (now !== mine) return;
          // Read at the send, and watched only from here: an update sent before the pop-up is there is dropped by the window.
          let first = rows;
          try { if (fresh) first = fresh(); } catch (error) { log('window', `quit pop-up rows not read again: ${error.message}`); }
          toWindow('quitPopup', {id: mine.id, rows: first, offer});
          if (fresh) watch(mine, first, fresh);
        });
      return true;
    },
    tell(state) { if (!now || !usable(getWindow())) return false; toWindow('quitPopup', {id: now.id, state}); return true; },
    close() { if (!now) return; end(); toWindow('quitPopup', null); },
  };
}
