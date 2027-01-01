// Connecting an iPhone, for the window (renderer/pages/phone-connect.js). The rules are lib/phone-link.js's; here only what the window may know: names, days, the number, the drawn code. Never a key.
// The row shows only once our site has the feature on (its switch PHONE_COPY), or while a phone is connected, so it can always be disconnected.
import {phoneName} from './phone-model.js';
import {qr} from './qr.js';

const EVERY_MS = 5 * 60 * 1000;   // what is owed to the site is asked again this often, as lib/phone-telegram.js does

/** `applying(rows)`: takes the window's Applying rows for the next copy. */
export function registerPhoneHandlers({ipcMain, link, applying = () => {}, DEMO = false, setTimer = setInterval}) {
  const app = DEMO ? demoLink() : link;
  const shown = view => ({...view, phones: view.phones.map(phone => ({...phone, name: phoneName(phone.model)}))});
  ipcMain.handle('phoneState', async () => { const view = app.view(); return {...shown(view), offered: view.phones.length > 0 || view.telling || !view.ok || await app.offered()}; });
  ipcMain.handle('phoneBegin', async (_, agreed) => { const {text, ...done} = await app.begin(agreed); return done.ok ? {...done, code: qr(text)} : done; });
  ipcMain.handle('phoneLook', async () => { const seen = await app.look(); return seen.model ? {...seen, name: phoneName(seen.model)} : seen; });
  ipcMain.handle('phoneAllow', (_, id) => app.allow(String(id)));
  ipcMain.handle('phoneStoreAccess', (_, id, allow) => app.storeAccess(String(id), allow === true));
  ipcMain.handle('phoneRefuse', () => app.refuse());
  ipcMain.handle('phoneDisconnect', (_, id) => app.disconnect(String(id)));
  ipcMain.handle('phoneApplying', (_, rows) => { if (Array.isArray(rows)) applying(rows); return {ok: true}; });
  if (DEMO) return;
  const settle = () => app.settle().then(() => app.sync()).catch(() => {}).then(() => app.sendWaiting()).catch(() => {});   // a kept "Turn off" does not wait for a round that keeps failing
  settle();
  setTimer(settle, EVERY_MS).unref?.();
}

/** The demo's made-up phone: the number comes at the third look, and nothing leaves this computer. */
function demoLink() {
  let looks = 0, phones = process.env.JOBADABRA_DEMO_PHONE === 'connected' ? [{id: 'demo', model: 'iPhone17,3', allowed: '2026-12-24T09:41:00', seen: '2026-12-24T09:41:00'}] : [];
  // JOBADABRA_DEMO_PHONE=reads shows the line of the account's copy too (the store is off in the demo otherwise).
  if (process.env.JOBADABRA_DEMO_PHONE === 'reads') phones = [{id: 'demo', model: 'iPhone17,3', allowed: '2026-12-24T09:41:00', seen: '2026-12-24T09:41:00', reads: true}, {id: 'demo2', model: 'iPhone16,1', allowed: '2026-12-29T18:05:00', seen: null, reads: false}];
  return {storeAccess: async () => ({ok: false}), sendWaiting: async () => ({sent: 0}), view: () => ({ok: true, phones, telling: false, max: 3}), offered: async () => !!process.env.JOBADABRA_DEMO_PHONE, refuse: async () => ({ok: true}),
    begin: async () => { looks = 0; return {ok: true, text: `jobadabra-form://connect#${'demo-code-'.repeat(8)}`, ends: ''}; },
    look: async () => { looks += 1; return looks < 3 ? {step: 'waiting'} : {step: 'number', id: 'demo', number: '482 913', model: 'iPhone17,3', ready: looks > 3}; },
    allow: async () => { phones = [{id: 'demo', model: 'iPhone17,3', allowed: new Date().toISOString(), seen: null}]; return {ok: true, copied: true}; },
    disconnect: async () => { phones = []; return {ok: true, told: true}; }};
}
