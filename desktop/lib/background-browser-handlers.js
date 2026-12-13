// The window's calls for Jobadabra's browser (lib/background-browser-download.js): its state (with its size once it is there), start the download, Cancel. DEMO downloads nothing.
import fs from 'node:fs';
import path from 'node:path';

const DEMO_SIZE = 412 * 1048576;
/** The bytes of every file under `dir`, links left out (a Mac app's framework names its one copy several times); what cannot be read counts as nothing. */
function sizeOf(dir) {
  try {
    return fs.readdirSync(dir, {withFileTypes: true}).reduce((sum, entry) => {
      const at = path.join(dir, entry.name);
      return sum + (entry.isDirectory() ? sizeOf(at) : entry.isFile() ? fs.statSync(at).size : 0);
    }, 0);
  } catch { return 0; }
}

/** The window's calls for Jobadabra's browser: its state, start the download (never in DEMO, where `demoStep()` names the state: there, unless settings.demoBrowser says another), Cancel. `dir`: its folder; `busy()`: it is filling an
 *  application now, so a fresh copy would be put in its place under it: Re-download is refused ({refused: 'busy'}). Guard: test/guards/rules/ipc.test.js, test/unit/main/background-browser-handlers.test.js. */
export function registerBackgroundBrowserHandlers({ipcMain, addon, dir = '', busy = () => false, DEMO = false, demoStep = () => 'ready'}) {
  let size = 0;   // measured once per copy: a change of copy goes through another step first
  const state = () => {
    const now = DEMO ? {step: demoStep()} : addon.state();
    if (now.step !== 'ready') { size = 0; return now; }
    size ||= DEMO ? DEMO_SIZE : sizeOf(dir);
    return {...now, size};
  };
  ipcMain.handle('backgroundBrowserState', state);
  ipcMain.handle('backgroundBrowserStart', (_, options) => {
    const again = options?.again === true;
    if (again && busy()) return {...state(), refused: 'busy'};
    if (!DEMO) addon.start({again});
    return state();
  });
  ipcMain.handle('backgroundBrowserCancel', () => { addon.cancel(); return true; });
}
