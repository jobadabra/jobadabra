// The app's own pop-up for a question (owner, 13 Dec 2026: "convert all the system popups to our own app/custom popups"): the main side of renderer/own-popup.js. Callers keep Electron's
// `dialog.showMessageBox(window, options)`: `createOwnPopup().dialog` is that same object with this one method drawn by the window. File pickers and the `…Sync` boxes (before a window exists, or at quit) stay the system's.
// Invariants: a question never waits for the window: no usable window, or one that has not drawn it within DRAWN_MS, gives the system box; a window that reloads, crashes or closes answers "cancel";
// a notice that needs the person (show) outlives the page instead: it comes back after a reload, a crash or a reopened window, until it is answered or its reason is over; the channel takes only a button's number, only from the app's own window and only for a pop-up that is open. Guard: test/guards/safety/own-popup.test.js.
import {loaded, usable} from './quit-popup-handlers.js';

export const DRAWN_MS = 2000, LOAD_MS = 20_000, FRESH_MS = 1000;
const GONE = ['destroyed', 'render-process-gone', 'did-start-loading'], LOST = 'lost';

/** Electron's box options as the window's plain words; `danger` (ours, Electron ignores it) draws the action in red. */
export const viewOf = ({message = '', detail = '', buttons = [], type = '', defaultId = 0, cancelId = buttons.length - 1, danger = false, glyph = '', then = '', stay = false, popup = ''}) =>
  ({title: String(message), text: String(detail || ''), buttons: buttons.map(String), type, defaultId, cancelId, danger: !!danger, glyph, then, ...(stay ? {stay} : {}), ...(/^[a-z][a-z0-9-]{0,39}$/.test(popup) ? {popup} : {})});   // popup: its name in the pop-up counts (ours, Electron ignores it)

const wordsOf = ({title, text}) => ({title, text});

/** deps: {ipcMain, system: Electron's dialog, app, getWindow, toWindow, log}. -> {dialog, show}. */
export function createOwnPopup({ipcMain, system, app = null, getWindow, toWindow, log = () => {}, drawnMs = DRAWN_MS, freshMs = FRESH_MS}) {
  const open = new Map();   // id -> {end(answer), drawn()}
  let last = 0;
  ipcMain.handle('ownPopup', (event, given) => {
    const {id, said} = given || {}, asked = open.get(id);
    if (!asked || event.sender !== getWindow()?.webContents) return {ok: false};
    if (said === 'drawn') { asked.drawn(); return {ok: true}; }
    if (!Number.isInteger(said) || said < 0 || said >= asked.count) return {ok: false};
    asked.end(said);
    return {ok: true};
  });

  // One pop-up in `window` -> {answer: the pressed button's number, null when the window did not draw it in time (patient: no such limit), or LOST when its page went, close(), update(view): its title and text, never its buttons}.
  function draw(window, view, {patient = false} = {}) {
    const id = `ask-${++last}`, contents = window.webContents;
    let timer = null, end, drawn = false, words = wordsOf(view), sent = '';
    const tell = () => { if (drawn && JSON.stringify(words) !== sent) { sent = JSON.stringify(words); toWindow('ownPopup', {id, update: words}); } };
    const answer = new Promise(resolve => {
      const gone = () => end(LOST);
      end = said => {
        if (!open.delete(id)) return;
        clearTimeout(timer);
        if (!contents.isDestroyed?.()) for (const name of GONE) contents.removeListener(name, gone);
        resolve(said);
      };
      open.set(id, {count: view.buttons.length, end, drawn: () => { clearTimeout(timer); drawn = true; tell(); }});
      loaded(contents, LOAD_MS).then(() => {   // the question about interrupted jobs is asked during the start's load
        if (!open.has(id)) return;
        if (contents.isDestroyed?.()) { end(LOST); return; }
        for (const name of GONE) contents.once(name, gone);
        if (!patient) timer = setTimeout(() => { toWindow('ownPopup', {id, close: true}); end(null); }, drawnMs);
        sent = JSON.stringify(words);
        toWindow('ownPopup', {id, ...view, ...words});
      });
    });
    return {answer, update: next => { words = wordsOf(next); tell(); }, close: () => { if (open.has(id)) { toWindow('ownPopup', {id, close: true}); end(view.cancelId); } }};
  }

  // `fresh()` (ours) gives the question's options as they are now, or null when its reason is gone (the caller aborts `signal` then): read every freshMs while it is open (A239, 23 Dec 2026). -> stop().
  function keepFresh(shown, {fresh, signal}) {
    const close = () => shown.close(), watch = fresh && setInterval(() => {
      try { const next = fresh(); if (next) shown.update(viewOf(next)); } catch (error) { log('window', `question not read again: ${error.message}`); clearInterval(watch); }
    }, freshMs);
    watch?.unref?.();
    signal?.addEventListener('abort', close);
    return () => { clearInterval(watch); signal?.removeEventListener('abort', close); };
  }

  /** Electron's showMessageBox, drawn by the window. Same arguments, same {response}; `signal` closes it as Cancel, as Electron's does. */
  async function showMessageBox(...args) {
    const options = args.at(-1), view = viewOf(options), window = getWindow();
    if (usable(window)) {
      const shown = draw(window, view), stop = keepFresh(shown, options), said = await shown.answer, response = said === LOST ? view.cancelId : said;
      stop();
      if (response !== null) { log('window', 'question answered', {response, popup: true}); return {response, checkboxChecked: false}; }
      log('window', 'question not drawn in time: the system box');
    }
    const latest = options.fresh ? options.fresh() : options;   // the system box cannot change while it is open: it gets the words of this moment
    if (!latest || options.signal?.aborted) return {response: view.cancelId, checkboxChecked: false};
    return system.showMessageBox(...args.slice(0, -1).filter(Boolean), options.fresh ? {...options, ...latest, fresh: undefined} : options);
  }

  /**
   * A notice that needs the person (lib/app-notify.js): the pop-up, waiting in the window until they are back. A page that goes (a reload, a crash, a closed window) takes it along, so it is drawn again in
   * the next one. Never a system box. -> {answer, close()}; the answer is the person's, or the cancel button's number after close().
   */
  function show(options) {
    const view = viewOf(options);
    let shown = null, closed = false, settle;
    const answer = new Promise(resolve => { settle = resolve; });
    const later = () => setImmediate(() => { if (!closed) place(); });   // any new window (LinkedIn's sign-in is one too): place() waits again when ours is not there
    function place() {
      const window = getWindow();
      if (!window || window.isDestroyed() || window.webContents.isDestroyed?.()) { app?.once('browser-window-created', later); return; }
      shown = draw(window, view, {patient: true});
      shown.answer.then(said => { if (said !== LOST) settle(said); else if (!closed) place(); });
    }
    place();
    return {answer, close: () => { closed = true; app?.removeListener('browser-window-created', later); shown?.close(); settle(view.cancelId); }};
  }

  return {dialog: Object.assign(Object.create(system), {showMessageBox}), show};
}
