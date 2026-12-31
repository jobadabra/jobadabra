// Guard: privacy — without it a person's Telegram bot key could leave their computer before their yes, or stay on our server after they turned the link off (lib/phone-telegram.js). Fakes only: no site, Telegram or Keychain.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {TRIAL_KEY} from '../../../lib/ai-free.js';
import {registerCloudHandlers} from '../../../lib/cloud-handlers.js';
import {logTo} from '../../../lib/log.js';
import {t} from '../../../i18n/index.js';
import '../../../i18n/screens-pages.js';
import {logText} from '../../log-text.mjs';
import {isOn, keepSettled, settle, turnOff, turnOn, viewOf, ROW} from '../../../lib/phone-telegram.js';

const TOKEN = '123456789:AAstand-in_key_of_nobody_0123456789', OFFERED = {id: ROW, phone: true, telegram: true};
function rig({settings = {}, answers = {}, secret = TOKEN} = {}) {
  const kept = {hostedSearch: {on: true}, notifyBy: ['email', 'telegram', 'app'], notifyEmail: 'alex@example.com', telegramChatId: 4242424242, ...settings};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: name => (name === 'TELEGRAM_BOT_TOKEN' ? secret : '')};
  const calls = [], reply = {PUT: {ok: true}, DELETE: {ok: true}, ...answers};
  const call = async (_, route, {method, body}) => { calls.push({route, method, body}); return reply[method]; };
  return {kept, storage, calls, reply, options: {call}, methods: () => calls.map(each => each.method)};
}
const yes = async () => true, soon = () => new Promise(setImmediate);
const on = async r => { assert.deepEqual(await turnOn(r.storage, yes, r.options), {ok: true}); r.calls.length = 0; return r; };

test('the switch shows only where the site offers it and it can work for this person', () => {
  assert.deepEqual(viewOf(rig().storage, OFFERED), {telegram: {on: false}});
  for (const row of [{...OFFERED, telegram: undefined}, {...OFFERED, phone: undefined}, {...OFFERED, confirm: true}, {...OFFERED, id: 'app-applied'}]) assert.deepEqual(viewOf(rig().storage, row), {});
  for (const settings of [{hostedSearch: {on: false}}, {notifyBy: ['email']}, {notifyBy: ['telegram']}, {telegramChatId: null}, {telegramChatId: -1001234567890}, {mailRows: [{id: ROW, choice: 'off'}]}]) {
    assert.deepEqual(viewOf(rig({settings}).storage, OFFERED), {}, JSON.stringify(settings));
  }
  assert.deepEqual(viewOf(rig({secret: ''}).storage, OFFERED), {});
});

test('the question names the computer the person has', () => {
  assert.match(t('pagesExtraLabels.telegramAsk', {}, 'darwin'), /even with your Mac off/);
  assert.match(t('pagesExtraLabels.telegramAsk', {}, 'win32'), /even with your PC off/);
});

test('nothing leaves without the yes; the yes sends the key once, in that request only, never in a setting or a log', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-phone-telegram-')), r = rig();
  logTo(folder);
  try {
    await settle(r.storage, r.options); await turnOff(r.storage, r.options); keepSettled(r.storage, {setTimer: () => ({}), options: r.options}); await soon();
    assert.deepEqual(r.calls, []);
    assert.deepEqual(await turnOn(r.storage, async () => false, r.options), {ok: false}, 'the site does not offer it');
    assert.deepEqual(r.calls, []);
    assert.deepEqual(await turnOn(r.storage, yes, r.options), {ok: true});
    assert.deepEqual(r.calls, [{route: '/api/hosted/phone-telegram', method: 'PUT', body: {token: TOKEN, chat: '4242424242', agreed: 1}}]);
    assert.equal(isOn(r.storage), true);
    await settle(r.storage, r.options);
    assert.equal(r.calls.length, 1, 'nothing to change');
    const logged = logText(path.join(folder, 'app.log'));
    assert.match(logged, /form link in Telegram: turned on/);
    assert.ok(![JSON.stringify(r.kept), logged].some(text => text.includes(TOKEN) || text.includes('4242424242') && text === logged));
  } finally { fs.rmSync(folder, {recursive: true, force: true}); }
});

test('each way out takes the key back at once', async () => {
  const pressed = await on(rig());
  await turnOff(pressed.storage, pressed.options);
  assert.deepEqual([pressed.methods(), isOn(pressed.storage), pressed.kept.phoneTelegram], [['DELETE'], false, null]);
  for (const change of [{hostedSearch: {on: false}}, {notifyBy: ['email', 'app']}, {notifyBy: ['telegram', 'app']}, {telegramChatId: null}, {mailRows: [{id: ROW, choice: 'off'}]}]) {
    const r = await on(rig());
    Object.assign(r.kept, change);
    await settle(r.storage, r.options);
    assert.deepEqual([r.methods(), isOn(r.storage)], [['DELETE'], false], JSON.stringify(change));
  }
});

test('a taking back the site did not confirm is owed: off here at once, asked again until it answers, also after a restart', async () => {
  const r = await on(rig());
  r.reply.DELETE = {ok: false, error: 'offline'};
  assert.deepEqual(await turnOff(r.storage, r.options), {ok: true});
  assert.deepEqual([isOn(r.storage), r.kept.phoneTelegram], [false, {owed: true}]);
  await settle(r.storage, r.options);
  assert.deepEqual([r.methods(), r.kept.phoneTelegram], [['DELETE', 'DELETE'], {owed: true}]);
  r.reply.DELETE = {ok: true};
  keepSettled(r.storage, {setTimer: () => ({}), options: r.options}); await soon();
  assert.equal(r.kept.phoneTelegram, null);
  r.calls.length = 0; await settle(r.storage, r.options);
  assert.deepEqual(r.calls, []);
  const none = await on(rig({answers: {DELETE: {ok: false, status: 401}}}));
  await turnOff(none.storage, none.options);
  assert.equal(none.kept.phoneTelegram, null, 'no account at the site: nothing is held');
});

test('a look while the yes is on its way leaves it standing', async () => {
  const r = rig(), saying = turnOn(r.storage, yes, r.options), looks = [settle(r.storage, r.options)];
  const slow = async (...args) => { looks.push(settle(r.storage, r.options)); return r.options.call(...args); };   // and one in the middle of the request, as the 5-minute look may fall
  await saying; await Promise.all(looks);
  assert.deepEqual([r.methods(), isOn(r.storage)], [['PUT'], true]);
  await turnOff(r.storage, r.options); r.calls.length = 0;
  await turnOn(r.storage, yes, {call: slow}); await Promise.all(looks);
  assert.deepEqual([r.methods(), isOn(r.storage)], [['PUT'], true]);
});

test('a yes to older words is no yes to the new ones: the key goes, and the person is asked again', async () => {
  const r = rig({settings: {phoneTelegram: {agreed: 0.5, at: '2026-12-24T00:00:00.000Z'}}});
  assert.deepEqual(viewOf(r.storage, OFFERED), {telegram: {on: false}});
  await settle(r.storage, r.options);
  assert.deepEqual([r.methods(), r.kept.phoneTelegram], [['DELETE'], null]);
});

test('a yes that did not arrive for sure is taken back, and a quick on and off ends off', async () => {
  const lost = rig({answers: {PUT: {ok: false, error: 'timeout'}}});
  assert.deepEqual(await turnOn(lost.storage, yes, lost.options), {ok: false});
  assert.deepEqual([lost.methods(), isOn(lost.storage)], [['PUT', 'DELETE'], false]);
  const quick = rig();
  await Promise.all([turnOn(quick.storage, yes, quick.options), turnOff(quick.storage, quick.options)]);
  assert.deepEqual([quick.methods(), isOn(quick.storage)], [['PUT', 'DELETE'], false]);
});

test('the real buttons: Disconnect Telegram, Always on off, Delete everything and another bot each take the key back at our site', async () => {
  const real = globalThis.fetch, folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-phone-telegram-ways-'));
  try {
    for (const [button, given] of [['telegramDisconnect'], ['hostedOff'], ['hostedDelete'], ['telegramConnect', '987654321:AAanother_stand-in_key_of_nobody_012345']]) {
      const asked = [], handlers = {}, secrets = {TELEGRAM_BOT_TOKEN: TOKEN, [TRIAL_KEY]: 'JPF1.install-0001.tok'}, r = rig({settings: {phoneTelegram: {agreed: 1, at: '2026-12-24T00:00:00.000Z'}, poolInstallId: 'install-0001'}});
      const storage = {...r.storage, secret: name => secrets[name] || '', setSecret: (name, value) => { secrets[name] = value; }, path: name => path.join(folder, name), readText: () => '', secretsPresent: () => ({})};
      globalThis.fetch = async (url, {method = 'GET'} = {}) => {   // stand-ins for our site and for Telegram: nothing leaves this test
        const {host, pathname} = new URL(url);
        if (host !== 'api.telegram.org') { asked.push(`${method} ${pathname}`); return Response.json({ok: true, everything: true}); }
        return Response.json({ok: true, result: pathname.endsWith('/getMe') ? {username: 'stand_in_bot'} : pathname.endsWith('/getUpdates') ? [{update_id: 1, message: {text: '/start', date: 4102444800, chat: {id: 5151, type: 'private'}}}] : {}});
      };
      const handle = (name, run) => { handlers[name] = run; };
      registerCloudHandlers({DEMO: false, cloud: () => null, dialog: {}, handleImportant: (name, _, run) => handle(name, run), ipcMain: {handle}, needsNotion: () => null, powerMonitor: null, restartTelegram: () => {}, shell: {}, storage, toWindow: () => {}, getWindow: () => null});
      const done = await handlers[button]({}, given);
      assert.equal(done.ok, true, `${button}: ${done.error || ''}`);
      assert.ok(asked.includes('DELETE /api/hosted/phone-telegram'), `${button}: ${asked}`);
      // turning Always on off, by its own button, deletes what is stored before the schedule is switched off (there is no server-side erase on {on: false})
      if (button === 'hostedOff') assert.ok(asked.indexOf('DELETE /api/hosted/data') >= 0 && asked.indexOf('DELETE /api/hosted/data') < asked.lastIndexOf('PUT /api/hosted/schedule'), `${button}: ${asked}`);
      assert.deepEqual([isOn(storage), r.kept.phoneTelegram], [false, null], button);
    }
  } finally { globalThis.fetch = real; fs.rmSync(folder, {recursive: true, force: true}); }
});

test('a delete our site does not confirm still takes the Telegram key back: what it held for the app is gone', async () => {
  const real = globalThis.fetch, folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-phone-telegram-unconfirmed-'));
  try {
    const asked = [], handlers = {}, secrets = {TELEGRAM_BOT_TOKEN: TOKEN, [TRIAL_KEY]: 'JPF1.install-0001.tok'}, r = rig({settings: {phoneTelegram: {agreed: 1, at: '2026-12-24T00:00:00.000Z'}, poolInstallId: 'install-0001'}});
    const storage = {...r.storage, secret: name => secrets[name] || '', setSecret: (name, value) => { secrets[name] = value; }, path: name => path.join(folder, name), readText: () => '', secretsPresent: () => ({})};
    globalThis.fetch = async (url, {method = 'GET'} = {}) => { asked.push(`${method} ${new URL(url).pathname}`); return Response.json({ok: true}); };
    registerCloudHandlers({DEMO: false, cloud: () => null, dialog: {}, handleImportant: (name, _, run) => { handlers[name] = run; }, ipcMain: {handle: (name, run) => { handlers[name] = run; }}, needsNotion: () => null, powerMonitor: null, restartTelegram: () => {}, shell: {}, storage, toWindow: () => {}, getWindow: () => null});
    const done = await handlers.hostedDelete({});
    assert.equal(done.ok, false);
    assert.ok(asked.includes('DELETE /api/hosted/phone-telegram'), `${asked}`);
  } finally { globalThis.fetch = real; fs.rmSync(folder, {recursive: true, force: true}); }
});
