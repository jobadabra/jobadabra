// The window's calls for Jobadabra's browser (lib/background-browser-download.js): its state, start the download, Cancel. DEMO downloads nothing.
/** The window's calls for Jobadabra's browser: its state, start the download (never in DEMO, where `demoStep()` names the state: there, unless settings.demoBrowser says another), Cancel. Guard: test/guards/rules/ipc.test.js. */
export function registerBackgroundBrowserHandlers({ipcMain, addon, DEMO = false, demoStep = () => 'ready'}) {
  const state = () => (DEMO ? {step: demoStep()} : addon.state());
  ipcMain.handle('backgroundBrowserState', state);
  ipcMain.handle('backgroundBrowserStart', () => { if (!DEMO) addon.start(); return state(); });
  ipcMain.handle('backgroundBrowserCancel', () => { addon.cancel(); return true; });
}
