// Electron main script for quit-ends.test.js: the app's own quit hook (lib/ready-auto.js startAutoSend) in a throwaway Electron with one hidden window and nothing to hand over, quit in the way QUIT_PROBE_HOW names.
// Its own throwaway userData folder; no page, no network, no Keychain.
import {BrowserWindow, app, powerMonitor} from 'electron';
import path from 'node:path';
import {startAutoSend} from '../../lib/ready-auto.js';

const folder = process.env.QUIT_PROBE_DIR, how = process.env.QUIT_PROBE_HOW;
if (!folder) throw new Error('QUIT_PROBE_DIR is required');
app.setPath('userData', path.join(folder, 'user-data'));
app.dock?.hide();
app.on('window-all-closed', () => {});   // as the app on a Mac (lib/lifecycle.js): closing the window alone never ends it
app.whenReady().then(async () => {
  startAutoSend(() => Promise.resolve(), {app, powerMonitor});
  const window = new BrowserWindow({show: false});
  await window.loadURL('data:text/html,<title>quit probe</title>');
  // From outside, as the Dock's Quit and a logout reach it (Electron starts the quit itself), or from our own code, as the menu's Quit does.
  if (how === 'code') app.quit(); else process.kill(process.pid, 'SIGTERM');
});
