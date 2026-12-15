// LinkedIn messages, read directly (lib/linkedin-messages.js): the window's three channels (state, the switch, "Read now") and the schedule's start. In demo mode and in a twin
// nothing is read or scheduled (a twin runs nothing on a schedule: lib/twin.js). Guard: test/unit/main/linkedin-messages.test.js.
import * as pipeline from './pipeline.js';
import {isTwin} from './twin.js';
import {linkedinTell} from './linkedin-notice.js';
import {setOn, startMessages, view} from './linkedin-messages.js';

const DEMO_VIEW = {on: true, active: true, signedIn: true, last: {state: 'done', at: new Date(Date.now() - 40 * 60000).toISOString(), updates: 0}, everyHours: 3};

/** Register the three channels and, outside demo and twin, start the schedule. `start` is lib/linkedin-messages.js startMessages (a test passes a fake). -> the schedule, or null. */
export function registerLinkedinMessages({DEMO, ipcMain, storage, notify, start = startMessages}) {
  const live = !DEMO && !isTwin();
  const schedule = live ? start(storage, {runEngine: pipeline.run, ...(notify ? {tell: linkedinTell({storage, notify})} : {})}) : null;
  ipcMain.handle('linkedinMessagesState', () => (DEMO ? DEMO_VIEW : view(storage)));
  ipcMain.handle('linkedinMessagesSet', (_, on) => (DEMO ? {...DEMO_VIEW, on: !!on} : setOn(storage, on === true)));
  ipcMain.handle('linkedinMessagesReadNow', async () => {
    if (!schedule) return DEMO ? DEMO_VIEW : view(storage);
    await schedule.readNow('you');
    return view(storage);
  });
  return schedule;
}
