// Electron main script for second-copy.test.js: one copy of the app's single-instance rule (lib/lifecycle.js claimInstance, lib/restart.js) in a throwaway Electron with a hidden window.
// Each copy appends what happens to it in SECOND_PROBE_DIR/events.log (one JSON line: pid, event); SECOND_PROBE_HOLD_MS holds this copy's quit that long, as Ready's last send does (lib/ready-auto.js).
import {BrowserWindow, app} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {claimInstance} from '../../lib/lifecycle.js';
import {createRestarter} from '../../lib/restart.js';

const folder = process.env.SECOND_PROBE_DIR;
if (!folder) throw new Error('SECOND_PROBE_DIR is required');
const note = (event, extra = {}) => fs.appendFileSync(path.join(folder, 'events.log'), `${JSON.stringify({pid: process.pid, event, ...extra})}\n`);
app.setPath('userData', path.join(folder, 'user-data'));
app.dock?.hide();
app.on('window-all-closed', () => {});   // as the app on a Mac: closing the window alone never ends it
let window = null, underWay = false, held = false;
const createWindow = () => { window = new BrowserWindow({show: false}); window.on('closed', () => { window = null; }); note('window'); return window; };
const restarter = createRestarter({app, log: message => note(message)});   // the app's one relaunch path, as main.js wires it
const first = claimInstance({app, getWindow: () => window, createWindow, quitting: () => underWay, reopen: () => restarter.reopenAfterQuit('a second copy was started during the quit'), onSecondCopy: duringQuit => note('second copy seen', {duringQuit: !!duringQuit})});
note(first ? 'first copy' : 'second copy');
app.on('before-quit', event => {
  underWay = true;
  const hold = Number(process.env.SECOND_PROBE_HOLD_MS || 0);
  if (held || !hold) return;
  event.preventDefault(); held = true;
  setTimeout(() => app.quit(), hold);
});
process.on('exit', () => note('exit'));
if (first) app.whenReady().then(() => { createWindow(); note('ready'); });
