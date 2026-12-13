// The app's own pop-up for a question (owner, 13 Dec 2026: "convert all the system popups to our own app/custom popups"): the main side of renderer/own-popup.js. Callers keep Electron's
// `dialog.showMessageBox(window, options)`: `createOwnPopup().dialog` is that same object with this one method drawn by the window. File pickers and the `…Sync` boxes (before a window exists, or at quit) stay the system's.
// Invariants: a question never waits for the window: no usable window, or one that has not drawn it within DRAWN_MS, gives the system box; a window that reloads, crashes or closes answers "cancel";
// the channel takes only a button's number, only from the app's own window and only for a pop-up that is open. Guard: test/guards/safety/own-popup.test.js.
import {usable} from './quit-popup-handlers.js';

export const DRAWN_MS = 2000, LOAD_MS = 20_000;
const GONE = ['destroyed', 'render-process-gone', 'did-start-loading'];

/** Electron's box options as the window's plain words; `danger` (ours, Electron ignores it) draws the action in red. */
export const viewOf = ({message = '', detail = '', buttons = [], type = '', defaultId = 0, cancelId = buttons.length - 1, danger = false, glyph = '', then = ''}) =>
  ({title: String(message), text: String(detail || ''), buttons: buttons.map(String), type, defaultId, cancelId, danger: !!danger, glyph, then});

// The page is there: at once, or when the start's load has finished (the question about interrupted jobs is asked during it).
const loaded = contents => (contents.isLoading?.() ? new Promise(resolve => { const timer = setTimeout(resolve, LOAD_MS); contents.once('did-finish-load', () => { clearTimeout(timer); resolve(); }); }) : Promise.resolve());

/** deps: {ipcMain, system: Electron's dialog, app, getWindow, toWindow, log}. -> {dialog, show}. */
export function createOwnPopup({ipcMain, system, app = null, getWindow, toWindow, log = () => {}, drawnMs = DRAWN_MS}) {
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

  // One pop-up in `window` -> {answer: the pressed button's number, or null when the window did not draw it in time, close()}.
  function draw(window, view) {
    const id = `ask-${++last}`, contents = window.webContents;
    let timer = null, end;
    const answer = new Promise(resolve => {
      const gone = () => end(view.cancelId);
      end = said => {
        if (!open.delete(id)) return;
        clearTimeout(timer);
        if (!contents.isDestroyed?.()) for (const name of GONE) contents.removeListener(name, gone);
        resolve(said);
      };
      open.set(id, {count: view.buttons.length, end, drawn: () => clearTimeout(timer)});
      loaded(contents).then(() => {
        if (!open.has(id)) return;
        for (const name of GONE) contents.once(name, gone);
        timer = setTimeout(() => { toWindow('ownPopup', {id, close: true}); end(null); }, drawnMs);
        toWindow('ownPopup', {id, ...view});
      });
    });
    return {answer, close: () => { if (open.has(id)) { toWindow('ownPopup', {id, close: true}); end(view.cancelId); } }};
  }

  /** Electron's showMessageBox, drawn by the window. Same arguments, same {response}. */
  async function showMessageBox(...args) {
    const options = args.at(-1), view = viewOf(options), window = getWindow();
    if (usable(window)) {
      const response = await draw(window, view).answer;
      if (response !== null) { log('window', 'question answered', {response, popup: true}); return {response, checkboxChecked: false}; }
      log('window', 'question not drawn in time: the system box');
    }
    return system.showMessageBox(...args.filter(Boolean));
  }

  /**
   * A notice that needs the person (lib/app-notify.js): the pop-up, waiting in the window until they are back; with the window closed, shown when it opens again. Never a system box.
   * -> {answer, close()}; the answer is the cancel button's number when it was closed or could not be drawn.
   */
  function show(options) {
    const view = viewOf(options);
    let shown = null, closed = false, settle;
    const answer = new Promise(resolve => { settle = resolve; });
    const start = window => { shown = draw(window, view); shown.answer.then(said => settle(said ?? view.cancelId)); };
    const window = getWindow(), later = (_, opened) => setImmediate(() => { if (!closed && getWindow() === opened) start(opened); });
    if (window && !window.isDestroyed()) start(window); else app?.once('browser-window-created', later);
    return {answer, close: () => { closed = true; app?.removeListener('browser-window-created', later); shown?.close(); settle(view.cancelId); }};
  }

  return {dialog: Object.assign(Object.create(system), {showMessageBox}), show};
}
