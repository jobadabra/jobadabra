// An address another install already uses (lib/email-join.js): the app asks the site for a code by itself, Settings → Notifications takes it, and the choice the person made is then saved. Never our real site.
// Why (13 Dec 2026, owner): he typed his own address, it was refused ("already has a Jobadabra account") and no row could be turned on: an older install of his held it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerNotifyHandlers} from '../lib/notify-handlers.js';
import {notes} from '../renderer/notify-words.js';

const NOW = Date.parse('2026-12-13T10:00:00Z'), ME = 'me@example.com';
function app(t, answers, more = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: NOW});
  const kept = {notifyBy: ['app']}, calls = [], handles = new Map(), logs = [];
  const storage = {...more, settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'JOBADABRA_TRIAL_KEY' ? 'JPF1.fixture-install.token' : '')};
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname;
    calls.push([init.method, path, init.body ? JSON.parse(init.body) : null]);
    if (path === '/api/account/language') return {json: async () => ({ok: true})};
    const answer = answers.shift();
    if (!answer) throw new Error('unexpected request');
    return {json: async () => answer};
  });
  registerNotifyHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, storage, DEMO: false, log: (...args) => logs.push(args)});
  return {kept, calls, logs, invoke: (name, ...args) => handles.get(name)({}, ...args)};
}
const choice = {by: ['email', 'app'], email: ' Me@Example.com ', cadence: 'weekly'};

test('scenario: an address another install uses: refused, a code asked by itself, the code entered, and e-mail is on', async t => {
  const {kept, calls, logs, invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true, minutes: 10}, {ok: true, email: null}, {ok: true}, {ok: true}, {ok: true, email: ME, confirmed: true}]);
  const refused = await invoke('notifySave', choice);
  assert.equal(refused.ok, false);
  assert.equal(refused.join, ME);
  assert.match(refused.error, /6-digit code/);
  assert.deepEqual(kept.notifyBy, ['app'], 'nothing is promised before the code');
  const waiting = await invoke('notifyState');
  assert.equal(waiting.join, ME, 'the field is still there after a reload');
  assert.match(notes(waiting).join, /me@example\.com/);
  assert.deepEqual(await invoke('notifyJoin', ' 123 456 '), {ok: true});
  assert.deepEqual(calls.filter(([, path]) => path !== '/api/account/language').map(([method, path, body]) => [method, path, body?.code || body?.email || '']), [
    ['PUT', '/api/account/email', ME], ['POST', '/api/account/email/join', ME], ['GET', '/api/account/email', ''], ['POST', '/api/account/email/join/verify', '123456'], ['PUT', '/api/account/email', ME]]);
  assert.deepEqual([kept.notifyEmail, kept.notifyBy, kept.notifyCadence], [ME, ['email', 'app'], 'weekly'], 'the choice the person made before the code');
  assert.ok(kept.emailConsent?.at);
  assert.equal((await invoke('notifyState')).join, '');
  assert.ok(!JSON.stringify(logs).includes('example.com') && !JSON.stringify(logs).includes('123456'), 'neither the address nor the code is logged');
});

test('each refusal of a code says what to do, and the field stays', async t => {
  const {invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true}, {ok: false, error: 'wrong', left: 4}, {ok: false, error: 'locked'}, {ok: false, error: 'expired'}, {ok: true}, {ok: false, error: 'wait'}, {ok: true, email: null}]);
  await invoke('notifySave', choice);
  assert.match((await invoke('notifyJoin', '')).error, /6 digits/, 'no request for an empty code');
  assert.match((await invoke('notifyJoin', '000000')).error, /not right/);
  assert.match((await invoke('notifyJoin', '000000')).error, /tomorrow/);
  assert.match((await invoke('notifyJoin', '000000')).error, /Send a new code/);
  assert.deepEqual(await invoke('notifyJoinAgain'), {ok: true});
  assert.match((await invoke('notifyJoinAgain')).error, /tomorrow/);
  assert.equal((await invoke('notifyState')).join, ME);
});

test('no code could be sent: the reason, and no field that waits for nothing', async t => {
  const {kept, invoke} = app(t, [{ok: false, error: 'taken'}, {ok: false, error: 'not_sent'}]);
  const refused = await invoke('notifySave', choice);
  assert.equal(refused.join, undefined);
  assert.match(refused.error, /could not be sent/);
  assert.ok(!kept.notifyJoin);
});

test('an e-mail switch pressed with that address leads to the code too', async t => {
  const {kept, invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true}]);
  const refused = await invoke('mailChoiceSet', 'app-matches', true, {address: ME, name: 'New matches'});
  assert.deepEqual([refused.ok, refused.join], [false, ME]);
  assert.match(refused.error, /6-digit code/);
  assert.deepEqual(kept.notifyJoin.by, ['app', 'email']);
});

test('another switch pressed while a code is awaited mails no second code, and is kept for when the code is entered', async t => {
  const {kept, calls, invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true}, {ok: false, error: 'taken'}, {ok: false, error: 'taken'}, {ok: true}]);
  const asked = () => calls.filter(([, path]) => path.endsWith('/join')).length;
  await invoke('notifySave', choice);
  assert.equal((await invoke('notifySave', {...choice, cadence: 'daily'})).join, ME);
  assert.equal(asked(), 1);
  assert.equal(kept.notifyJoin.cadence, 'daily');
  t.mock.timers.setTime(NOW + 11 * 60000);
  assert.equal((await invoke('notifySave', choice)).join, ME);
  assert.equal(asked(), 2, 'the first code has ended');
});

test('the CV step says a code was sent, not only that e-mail is not on', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'email-join-'));
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
  fs.mkdirSync(path.join(folder, 'cv'), {recursive: true});
  for (const at of [folder, path.join(folder, 'cv')]) fs.writeFileSync(path.join(at, 'cv.json'), JSON.stringify({links: [{text: ME, href: `mailto:${ME}`}]}));
  const {invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true}], {dir: folder, userDir: folder, path: name => path.join(folder, name || '')});
  const refused = await invoke('emailConsentGive', {where: 'cv', given: 'switched'});
  assert.equal(refused.join, ME);
  assert.match(refused.error, /6-digit code/);
});

test('another address ends the wait, and so does a day', async t => {
  const {invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true}, {ok: true}, {ok: true, email: 'other@example.com'}, {ok: false, error: 'taken'}, {ok: true}, {ok: true, email: 'other@example.com'}]);
  await invoke('notifySave', choice);
  assert.equal((await invoke('notifySave', {...choice, email: 'other@example.com'})).ok, true);
  assert.equal((await invoke('notifyState')).join, '');
  await invoke('notifySave', choice);
  t.mock.timers.setTime(NOW + 25 * 3600000);
  assert.equal((await invoke('notifyState')).join, '');
});

// Why (13 Dec 2026, owner): "Add your e-mail address first." under a row was a dead end; `need` is what the window's pop-up turns into the way to the field (renderer/pages/mail-switches.js).
test('scenario: a switch pressed with no address anywhere: nothing is sent, and the refusal names the missing address', async t => {
  const {kept, calls, invoke} = app(t, []);
  const refused = await invoke('mailChoiceSet', 'app-matches', true, {address: '', name: 'New matches'});
  assert.deepEqual([refused.ok, refused.need, refused.error], [false, 'address', 'Add your e-mail address first.']);
  assert.deepEqual([calls, kept.notifyBy], [[], ['app']]);
});

// Why (13 Dec 2026, owner): "unsubscribing from the previous email should be secure": the choice goes with the code, and nothing is saved here before it.
test('scenario: another profile uses the address: the right code names it, and the choice goes back with the same code', async t => {
  const other = {id: 'aa', profile: 'Alex Example · SRE · Geneva', computer: 'OFFICE-PC', lastSeen: '2026-12-11T10:00:00Z'};
  const {kept, calls, logs, invoke} = app(t, [{ok: false, error: 'taken'}, {ok: true, minutes: 10}, {ok: false, error: 'choose', full: false, installs: [other]}, {ok: true}, {ok: true}]);
  await invoke('notifySave', choice);
  const asked = await invoke('notifyJoin', '123456');
  assert.deepEqual([asked.ok, asked.choose], [false, {full: false, installs: [other]}]);
  assert.deepEqual(kept.notifyBy, ['app'], 'nothing is on before the choice');
  assert.deepEqual(await invoke('notifyJoin', '123456', {stop: ['aa']}), {ok: true});
  const sent = calls.filter(([, path]) => path.endsWith('/join/verify')).map(([, , body]) => body);
  assert.deepEqual(sent.map(body => [body.code, body.ask, body.stop]), [['123456', true, undefined], ['123456', true, ['aa']]]);
  assert.ok(sent.every(body => body.computer), 'the site learns what this install is called');
  assert.deepEqual(kept.notifyBy, ['email', 'app']);
  assert.ok(!JSON.stringify(logs).includes('OFFICE-PC') && !JSON.stringify(logs).includes('Alex'), 'no name is logged');
});
