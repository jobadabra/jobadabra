// The account sign-in's IPC (Settings → Data & backup, renderer/account-devices.js): sign in with a mailed code, the signed-in devices and Sign out. Signing this
// computer out asks first and says what happens to changes not sent yet; signed out (by anyone), its copy of the account's data goes. Demo mode shows made-up devices and signs nothing out. Guarded by test/unit/main/account-devices.test.js.
import '../i18n/account-devices.js';
import '../i18n/screens-helpers.js';
import {getLocale, t} from '../i18n/index.js';
import {log as appLog} from './log.js';
import {ADOPT, adoptMoved} from './adopt-moved.js';
import {dropStoppedMove} from './drop-stopped-move.js';
import {registerAccountSync} from './account-sync-handlers.js';
import * as device from './store/device.js';
import * as engine from './store/engine.js';
import {phoneName} from './phone-model.js';

const DEMO_DEVICES = [
  {id: 'demo-1', kind: 'mac', name: 'Demo MacBook', added: '2026-12-02T09:00:00Z', seen: '2027-01-01T08:00:00Z', this: true},
  {id: 'demo-2', kind: 'iphone', name: 'Demo iPhone', added: '2026-12-20T18:00:00Z', seen: '2026-12-31T19:00:00Z', this: false},
  {id: 'demo-3', kind: 'mac', name: 'Office computer', added: '2026-11-11T10:00:00Z', seen: '2026-11-30T10:00:00Z', this: false},
];

// The iPhones our site says may read the account's data, as people know them. An older site, or one that could not tell, sends no list: then no row, never a guess.
const allowedPhones = said => (Array.isArray(said) ? said : []).filter(each => each?.allowed && !Number.isNaN(Date.parse(each.allowed))).map(each => ({name: phoneName(each.model), allowed: each.allowed}));

// What the account store still has to send; null with no account store chosen.
const syncState = async storage => (storage.settings().store === 'server' ? engine.call(storage, 'sync', 'state') : null);

// The account store's copy on this computer goes with the sign-in (src/stores/server_signout.py); with no account store chosen there is none.
const dropCopy = async storage => { if (storage.settings().store === 'server') await engine.call(storage, 'sync', 'forget'); };

/** The words for a refused start or verify. */
function refusal({status, error}) {
  if (error === 'devices') return t('accountDevices.full');
  if (error === 'wrong') return t('accountDevices.wrongCode');
  if (error === 'bad_address') return t('accountDevices.badAddress');
  if (error === 'expired') return t('helperMore.codeExpiredAsk');
  if (error === 'locked' || status === 429) return t('helperMore.codeTooManyAsk');
  return t('accountDevices.offline');
}

/**
 * Registers accountDevices -> {signedIn: false, offered} or {signedIn: true, ok, devices}; accountDeviceSignOut(id) -> {ok, cancelled?, self?, message?};
 * accountSignIn('start', {email}) -> {ok, ask, minutes} and accountSignIn('verify', {email, code, ask}) -> {ok} (either: {ok: false, message, devices?}).
 */
export function registerAccountDevices({DEMO, dialog, getWindow, ipcMain, storage, calls = device, drop = dropCopy, dropHalf = dropStoppedMove, state = syncState, adopt = adoptMoved}) {
  registerAccountSync({DEMO, dialog, getWindow, ipcMain, storage});
  const leave = async () => {
    try { await drop(storage); } catch (error) { appLog('account', 'the copy on this computer was not removed', {error: error.message}); return false; }
    storage.setSecret('JOBADABRA_DEVICE_TOKEN', '');
    return true;
  };
  const current = async () => {
    if (DEMO) return process.env.JOBADABRA_DEMO_SIGNIN ? {signedIn: false, offered: true} : {signedIn: true, ok: true, devices: DEMO_DEVICES, ...(process.env.JOBADABRA_DEMO_PHONE && {phones: allowedPhones([{model: 'iPhone18,2', allowed: '2027-01-03T12:00:00Z'}])}), ...(process.env.JOBADABRA_DEMO_SYNC && {sync: {waiting: 3, refused: 2, notHere: false}})};
    if (!calls.signedIn(storage).token) return {signedIn: false, offered: await calls.offered(storage)};
    const got = await calls.list(storage);
    // Signed out from another device: the copy goes, then the token, and the sign-in comes back. A site that is only busy (503) changes nothing.
    if (got.status === 401 && got.error === 'signed out' && await leave()) return {signedIn: false, offered: await calls.offered(storage)};
    const sync = await state(storage).catch(() => null);
    return {signedIn: true, ok: got.ok, devices: got.ok ? got.devices : [], ...(got.ok && {phones: allowedPhones(got.phones)}), ...(sync && {sync: {waiting: sync.waiting, refused: sync.refused, notHere: !!sync.not_here}})};
  };
  // Right after a sign-in, and only then (no reminder): a fresh computer is asked to show the data already on our servers (lib/adopt-moved.js).
  const offerData = async () => {
    const ask = async () => (await dialog.showMessageBox(getWindow(), {popup: 'adopt-account', type: 'question', message: t('accountDevices.adoptTitle'), detail: t('accountDevices.adoptBody'),
      buttons: [t('accountDevices.adoptYes'), t('accountDevices.adoptNo')], defaultId: 0, cancelId: 1})).response === 0;
    try { if (await adopt(storage, {ask}) === 'adopted') getWindow()?.reload(); } catch (error) { appLog('account', 'the data on our servers was not taken', {error: String(error?.code || error?.name || 'error')}); }
  };
  // Welcome's "Sign in" (renderer/pages/welcome-sign-in.js): only while taking the account's data is switched on and the site offers it to an unknown computer.
  ipcMain.handle('welcomeSignIn', async () => !DEMO && ADOPT.on && !calls.signedIn(storage).token && calls.offeredToAnyone());
  ipcMain.handle('accountSignIn', async (_, step, body = {}) => {
    if (DEMO) return {ok: false, message: t('accountDevices.offline')};
    const email = String(body.email || '').slice(0, 200), code = String(body.code || '').slice(0, 12), asked = String(body.ask || '').slice(0, 64);
    const got = step === 'start' ? await calls.start(email, {language: getLocale()}) : step === 'verify' ? await calls.verify(storage, {email, code, ask: asked}) : {ok: false};
    if (got.ok && step === 'verify') await offerData();
    if (got.ok) return step === 'start' ? {ok: true, ask: got.ask, minutes: got.minutes} : {ok: true};
    return {ok: false, message: refusal(got), ...(got.devices && {devices: got.devices.map(each => ({name: String(each.name || ''), seen: each.seen}))})};
  });
  // Signing this computer out is always asked about. So is another one with new computers on: it also stops what that one runs on our servers (the site's api/device.js).
  const sure = async found => {
    if (!found.this && !ADOPT.on) return true;
    const win = getWindow(), words = found.this ? {message: t('accountDevices.confirmTitle'), detail: t('accountDevices.confirmBody')}
      : {message: t('accountDevices.otherTitle', {name: found.name || ''}), detail: t('accountDevices.otherBody')};
    const {response} = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {popup: 'sign-out-computer', type: 'question', ...words,
      buttons: [t('accountDevices.signOut'), t('accountDevices.cancel')], defaultId: 1, cancelId: 1});
    return response === 0;
  };
  ipcMain.handle('accountDevices', current);
  ipcMain.handle('accountDeviceSignOut', async (_, id) => {
    // This computer is known by its own token, so it can be signed out with no answer from the site.
    const own = !DEMO && calls.signedIn(storage).token.split('.')[1];
    const found = own && id === own ? {id, this: true} : (await current()).devices?.find(each => each.id === id);
    if (!found) return {ok: false, message: t('accountDevices.signOutFailed')};
    if (!await sure(found)) return {ok: false, cancelled: true};
    if (DEMO) return {ok: true, self: found.this};
    if (found.this) {
      // While still signed in: after a new sign-in this computer is another device to the account. The sign-out goes on either way, and says so in the log.
      const dropped = await dropHalf(storage).catch(error => ({ok: false, error: error.name}));
      if (dropped?.ok === false) appLog('account', 'the half move was not dropped at sign-out', {error: String(dropped.error || dropped.keptThere || 'refused')});
      try { await drop(storage); } catch { return {ok: false, message: t('accountDevices.signOutFailed')}; }
      let told = false;
      try { ({told} = await calls.signOut(storage)); } catch (error) { appLog('account', 'the sign-out was not sent', {error: error.name}); }
      storage.setSecret('JOBADABRA_DEVICE_TOKEN', '');   // the copy is gone: signed in without it would be half signed out
      return {ok: true, self: true, ...(!told && {message: t('accountDevices.notTold')})};
    }
    const gone = await calls.remove(storage, id);
    return gone.ok || gone.status === 404 ? {ok: true} : {ok: false, message: t('accountDevices.signOutFailed')};
  });
}
