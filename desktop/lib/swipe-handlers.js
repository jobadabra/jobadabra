// Whether the window may go back on a two-finger swipe: only on a Mac with "Swipe between pages" on in System Settings, as Chrome does. Drawn by renderer/pages/swipe-back.js.
export function registerSwipe(ipcMain, systemPreferences, platform = process.platform) {
  ipcMain.handle('swipeAllowed', () => platform === 'darwin' && Boolean(systemPreferences?.isSwipeTrackingFromScrollEventsEnabled?.()));
}
