// The notifications history over IPC: the window's bell reads it, keeps what a toast of its own said and marks lines read (the list: lib/notice-history.js; the drawer: renderer/pages/notices.js).
import {keep, list, markRead} from './notice-history.js';

/** Registers the three calls; a kept notice tells the window its list changed. */
export function registerNoticeHistory({ipcMain, storage, toWindow}) {
  ipcMain.handle('noticesList', () => list(storage));
  ipcMain.handle('noticeKeep', (_, notice) => { if (keep(storage, notice || {})) toWindow('notices'); });
  ipcMain.handle('noticesRead', (_, id) => { markRead(storage, String(id)); return list(storage); });
}
