// The IPC of "Restore from Always on" (lib/restore.js; the window: renderer/pages/restore.js). The demo answers with a made-up profile and writes nothing. Guard: test/unit/main/restore.test.js.
import * as engineStore from './store/engine.js';
import * as restore from './restore.js';
import {log as appLog} from './log.js';

const DEMO_FOUND = {copiedAt: '2026-12-28T15:40:00Z', profile: true, titles: 6, places: 4, boards: 2, jobs: 38};
const DEMO_INSTALLS = [{id: 'a', profile: 'Alex Meyer', computer: 'Home laptop', lastSeen: '2026-12-28T15:40:00Z'}, {id: 'b', profile: 'Alex Meyer', computer: 'Office computer', lastSeen: '2026-11-02T09:00:00Z'},
  {id: 'c', profile: 'Alex Meyer', computer: 'Old laptop', lastSeen: '2026-08-19T09:00:00Z'}];

/** Registers restoreOffered, restoreStart, restoreVerify, restoreTake, restoreApply, restoreDrop, restoreNotices and restoreNoticeAnswer on ipcMain. A handler that throws answers {ok: false, reason: 'offline'}. */
export function registerRestoreHandlers({DEMO, engine, ipcMain, storage, toWindow}) {
  const safe = (work, demo) => async (_, ...args) => {
    if (DEMO) return demo(...args);
    try { return await work(...args); } catch (error) { appLog('hosted', 'restore: a step failed', {error: error.message}); return {ok: false, reason: 'offline'}; }
  };
  ipcMain.handle('restoreOffered', safe(() => restore.offered(), () => true));
  ipcMain.handle('restoreStart', safe(email => restore.start(storage, email), () => ({ok: true})));
  ipcMain.handle('restoreVerify', safe(given => restore.verify(storage, given || {}), ({code, stop} = {}) => (code === '000000' ? {ok: false, reason: 'wrong', left: 4} : code === '333333' && !stop ? {ok: false, choose: {full: true, installs: DEMO_INSTALLS}}
    : {ok: true, found: code === '111111' ? null : DEMO_FOUND})));
  ipcMain.handle('restoreTake', safe(email => restore.take(storage, email), () => ({ok: true, found: DEMO_FOUND})));
  ipcMain.handle('restoreApply', safe(async () => {
    const done = await restore.apply(storage, {call: engineStore.call, runEngine: engine});
    if (done.ok) toWindow('hostedArrived', {added: done.jobs});
    return done;
  }, () => ({ok: true, jobs: DEMO_FOUND.jobs, kept: false})));
  ipcMain.handle('restoreDrop', safe(() => { restore.drop(); return {ok: true}; }, () => ({ok: true})));
  ipcMain.handle('restoreNotices', safe(() => restore.notices(storage), () => []));
  ipcMain.handle('restoreNoticeAnswer', safe((id, remove) => restore.answerNotice(storage, String(id || ''), remove === true), () => ({ok: true})));
}
