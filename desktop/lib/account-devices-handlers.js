// The signed-in devices list's IPC (Settings → Always on, renderer/account-devices.js): the list and Sign out. Signing this computer out asks first and says what
// happens to changes not sent yet. Demo mode shows made-up devices and signs nothing out. Guarded by test/unit/main/account-devices.test.js.
import '../i18n/account-devices.js';
import {t} from '../i18n/index.js';
import * as device from './store/device.js';

const DEMO_DEVICES = [
  {id: 'demo-1', kind: 'mac', name: 'Demo MacBook', added: '2026-12-02T09:00:00Z', seen: '2027-01-01T08:00:00Z', this: true},
  {id: 'demo-2', kind: 'iphone', name: 'Demo iPhone', added: '2026-12-20T18:00:00Z', seen: '2026-12-31T19:00:00Z', this: false},
  {id: 'demo-3', kind: 'mac', name: 'Office computer', added: '2026-11-11T10:00:00Z', seen: '2026-11-30T10:00:00Z', this: false},
];

/** Registers accountDevices -> {signedIn: false} or {signedIn: true, ok, devices}, and accountDeviceSignOut(id) -> {ok, cancelled?, self?, message?}. */
export function registerAccountDevices({DEMO, dialog, getWindow, ipcMain, storage, calls = device}) {
  const current = async () => {
    if (DEMO) return {signedIn: true, ok: true, devices: DEMO_DEVICES};
    if (!calls.signedIn(storage).token) return {signedIn: false};
    const got = await calls.list(storage);
    return {signedIn: true, ok: got.ok, devices: got.ok ? got.devices : []};
  };
  ipcMain.handle('accountDevices', current);
  ipcMain.handle('accountDeviceSignOut', async (_, id) => {
    const found = (await current()).devices?.find(each => each.id === id);
    if (!found) return {ok: false, message: t('accountDevices.signOutFailed')};
    if (found.this) {
      const win = getWindow();
      const {response} = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {type: 'question', message: t('accountDevices.confirmTitle'),
        detail: t('accountDevices.confirmBody'), buttons: [t('accountDevices.signOut'), t('accountDevices.cancel')], defaultId: 1, cancelId: 1});
      if (response !== 0) return {ok: false, cancelled: true};
    }
    if (DEMO) return {ok: true, self: found.this};
    if (found.this) {
      const {told} = await calls.signOut(storage);
      return {ok: true, self: true, ...(!told && {message: t('accountDevices.notTold')})};
    }
    const gone = await calls.remove(storage, id);
    return gone.ok || gone.status === 404 ? {ok: true} : {ok: false, message: t('accountDevices.signOutFailed')};
  });
}
