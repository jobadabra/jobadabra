// A new computer and the copy another computer keeps at our servers (lib/restore.js, lib/hosted-handlers.js, lib/quit-always-on.js), pressed through the window's own calls. The site is a fake that holds one account; never our real site.
// Why (30 Dec 2026, owner): "how we can preserve his profile over a disk loss, but he having always on active": a new, almost empty computer must bring that copy back and never write over it unasked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerHostedHandlers} from '../lib/hosted-handlers.js';
import {listBoardsWith} from '../lib/hosted-search.js';
import {registerNotifyHandlers} from '../lib/notify-handlers.js';
import {asked, check, settle} from '../lib/quit-always-on.js';
import {leftToReconnect} from '../renderer/after-import-model.js';
import {model} from '../renderer/hosted-words.js';

const ME = 'alex@example.com', KEY = `JPF1.install-0002.${'a'.repeat(32)}`;
const OLD = {profile: 'Alex, a nurse in Bern', search: {target_roles: ['nurse']}};

/** The new computer (`files` are what it has) and the site: `held.copy` is the stored copy, `held.by` the computer that searches; `down` = the site answers 503 to questions. */
function world(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-journey-')), kept = {apply: {mode: 'auto'}}, handles = new Map(), at = name => path.join(dir, name || '');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {dir, path: (...parts) => path.join(dir, ...parts), settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'ANTHROPIC_API_KEY' ? KEY : ''), setSecret: () => {}, secretsPresent: () => ({}),
    readText: name => { try { return fs.readFileSync(at(name), 'utf8'); } catch { return ''; } }, writeText: (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); }};
  for (const [name, text] of Object.entries(files)) storage.writeText(name, text);
  const site = {copy: structuredClone(OLD), by: 'old', down: false, restore: true, mine: false, deleted: 0};
  const answer = {
    'GET /api/hosted/restore': () => [site.restore ? 401 : 404, {ok: false}],
    'POST /api/hosted/restore/start': () => [200, {ok: true, minutes: 10}],
    'POST /api/hosted/restore/verify': body => (body.code === '123456' ? [200, {ok: true, minutes: 15}] : [400, {ok: false, error: 'wrong', left: 4}]),
    'POST /api/hosted/restore/take': () => [200, {ok: true, found: true, copiedAt: '2026-12-28T15:40:00Z', config: site.copy, jobs: 0}],
    'GET /api/hosted/schedule': () => (site.down ? [503, {}] : site.away ? [200, {ok: true, copy: site.awayCopy, schedule: site.awayRow || null}] : [200, {ok: true, schedule: {state: 'on'}}]),
    'PUT /api/hosted/schedule': () => { site.by = 'new'; return [200, {ok: true}]; },
    'PUT /api/hosted/config': async body => { await site.slow; site.landedOn = site.mine ? 'theirs' : 'own'; site.copy = body; return [200, {ok: true}]; },
    'PUT /api/account/email': ({email}) => (email === ME && !site.mine ? [409, {ok: false, error: 'taken'}] : [200, {ok: true, email, confirmed: true}]),
    'POST /api/account/email/join': () => [200, {ok: true, minutes: 10}],
    'GET /api/account/email': () => (site.silent && site.asked ? [503, {}] : [200, {ok: true, email: site.mine ? ME : 'new@example.com'}]),
    'POST /api/account/email/join/verify': ({code, stop}) => {
      site.asked = true;
      if (code !== '123456') return [400, {ok: false, error: 'wrong', left: 4}];
      if (site.others && !stop) return [409, {ok: false, error: 'choose', full: false, installs: []}];
      if (site.lost !== 'request') site.mine = true;
      return site.lost ? [503, {}] : [200, {ok: true}];
    },
    'DELETE /api/hosted/data': async () => { if (site.noDelete) return [503, {}]; await site.slow; site.deleted++; site.deletedOf = site.mine ? ME : 'new@example.com'; return [200, {ok: true, everything: true}]; },
    'DELETE /api/store/consent': () => { if (!site.takesBack) return [503, {}]; site.takenBackOf = site.mine ? ME : 'new@example.com'; return [200, {ok: true}]; },
    'GET /api/hosted/inbox': () => [200, {ok: true, matches: []}],
  };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const [status, body] = await answer[`${init.method || 'GET'} ${new URL(url).pathname}`]?.(init.body ? JSON.parse(init.body) : null) || [404, {}];
    return Response.json(body, {status});
  });
  registerNotifyHandlers({ipcMain: {handle: (name, run) => handles.set(name, run)}, storage, DEMO: false, log: () => {}});
  const start = () => registerHostedHandlers({DEMO: false, dialog: {}, forgetPhones: async () => { site.phonesForgotten = true; }, engine: async () => ({code: 0, stdout: ''}), getWindow: () => null, ipcMain: {handle: (name, run) => handles.set(name, run)}, powerMonitor: null, storage, toWindow: () => {}});
  start();
  return {kept, site, storage, restart: start, pulled: () => new Promise(resolve => setTimeout(resolve, 50)), invoke: (name, ...args) => handles.get(name)({}, ...args)};
}
const FEW = {'profile.md': 'Alex', 'config/search.json': '{"target_roles":[]}'};

test('scenario: a lost computer: the code from the e-mail brings the profile back, and nothing applies by itself afterwards', async t => {
  const {kept, site, storage, invoke} = world(t);
  assert.equal(await invoke('restoreOffered'), true);
  await invoke('restoreStart', ME);
  assert.equal((await invoke('restoreVerify', {email: ME, code: '999999'})).reason, 'wrong');
  assert.equal((await invoke('restoreVerify', {email: ME, code: '123456'})).found.profile, true);
  assert.deepEqual([storage.readText('profile.md'), site.by, kept.setupDone], ['', 'old', undefined], 'found, and nothing changed yet');
  assert.equal((await invoke('restoreApply')).ok, true);
  assert.deepEqual([storage.readText('profile.md'), JSON.parse(storage.readText('config/search.json'))], [OLD.profile, OLD.search]);
  assert.deepEqual([kept.setupDone, kept.hostedSearch.on, kept.apply.mode], [true, true, 'fill']);
  assert.deepEqual(leftToReconnect({settings: kept, gmail: false, aiWorks: true}), ['cv', 'gmail', 'telegram'], 'Focus says what to connect again');
  assert.deepEqual([site.by, site.copy], ['new', OLD], 'this computer searches now, and the copy is the same');
});

test('scenario: Always on turned on from an almost empty computer: the stored copy stays until the person says "Replace it"', async t => {
  const {site, storage, kept, invoke} = world(t, FEW);
  site.down = true;
  assert.match((await invoke('hostedOn', {email: ME})).error, /Check your connection/, 'nobody can say whether a copy is there: nothing is sent');
  site.down = false;
  assert.deepEqual(await invoke('hostedOn', {email: ME}), {ok: false, stored: true, restore: true});
  assert.deepEqual([site.by, site.copy, kept.hostedSearch?.on], ['old', OLD, undefined]);
  assert.equal((await invoke('hostedOn', {email: ME, replace: true})).ok, true);
  assert.deepEqual([site.by, site.copy.profile], ['new', storage.readText('profile.md')]);
});

test('scenario: "Turn on" in the quit pop-up never reached the site: the other computer\'s Always on is not taken for this press, now or at the next start', async t => {
  const {site, storage, kept} = world(t, FEW);
  asked(storage, ME);
  assert.deepEqual(await check(storage), {known: true, on: false, profile: false});
  await settle(storage);
  assert.deepEqual([site.by, site.copy, kept.hostedSearch?.on, kept.alwaysOnAsked], ['old', OLD, undefined, null]);
});

// Why (1 Jan 2027): with the restore switched off at our site this computer heard "nothing there", and a lost disk's only copy was written over unasked.
test('scenario: a lost computer while the restore is switched off: the stored copy still stays until the person says "Replace it"', async t => {
  const {site, kept, storage, invoke} = world(t, FEW);
  site.restore = false;
  assert.equal(await invoke('restoreOffered'), false);
  assert.deepEqual(await invoke('hostedOn', {email: ME}), {ok: false, stored: true, restore: false});
  await invoke('hostedPush');
  assert.deepEqual([site.by, site.copy, kept.hostedSearch?.on], ['old', OLD, undefined]);
  site.down = true;
  assert.match((await invoke('hostedOn', {email: ME})).error, /Check your connection/);
  assert.deepEqual(site.copy, OLD);
  site.down = false;
  assert.equal((await invoke('hostedOn', {email: ME, replace: true})).ok, true);
  assert.equal(site.copy.profile, storage.readText('profile.md'));
});

test('scenario: Always on runs here for another address, then the code of the old one is entered: nothing goes over the old copy before "Replace it"', async t => {
  for (const restore of [true, false]) {
    const {site, kept, invoke} = world(t, FEW);
    site.restore = restore;
    Object.assign(kept, {hostedSearch: {on: true, email: 'new@example.com', copiedAt: '2027-01-01T08:00:00Z', after: 9}, notifyBy: ['email'], notifyEmail: 'new@example.com'});
    assert.equal((await invoke('notifySave', {by: ['email'], email: ME})).join, ME);
    assert.equal(kept.hostedSearch.on, true, 'no code yet: nothing changed');
    const joined = await invoke('notifyJoin', '123456');
    assert.deepEqual([joined.ok, joined.turnOnAgain], [true, true]);
    await invoke('hostedPush');
    assert.deepEqual([site.by, site.copy, kept.hostedSearch.on], ['old', OLD, false]);
    assert.deepEqual(await invoke('hostedOn', {}), {ok: false, stored: true, restore});
  }
});

/** Always on runs here for another address, and the code of ME was asked for. */
async function joining(t, more = {}) {
  const w = world(t, FEW);
  Object.assign(w.kept, {hostedSearch: {on: true, email: 'new@example.com', copiedAt: '2027-01-01T08:00:00Z', after: 9}, notifyBy: ['email'], notifyEmail: 'new@example.com'});
  await w.invoke('notifySave', {by: ['email'], email: ME});
  Object.assign(w.site, more);
  return {...w, before: structuredClone(w.kept.hostedSearch)};
}

// Why (1 Jan 2027): the site had moved the computer, its answer was lost, and Always on went on sending, over the other account's copy.
test('scenario: the code moved this computer and only the answer was lost: the site says so at once, Always on is off and the old copy stays', async t => {
  const {site, kept, invoke} = await joining(t, {lost: 'answer'});
  const joined = await invoke('notifyJoin', '123456');
  assert.deepEqual([joined.ok, joined.turnOnAgain], [true, true]);
  await invoke('hostedPush');
  assert.deepEqual([site.copy, kept.hostedSearch.on, kept.accountCheck], [OLD, false, null]);
});

/** The code was sent, its answer got lost, and the site cannot be asked: nobody knows which account this computer is on. */
async function unsure(t, lost) {
  const w = await joining(t, {lost, silent: true});
  assert.equal((await w.invoke('notifyJoin', '123456')).ok, false);
  assert.deepEqual(w.kept.hostedSearch, w.before, 'the card still says on, with its "Turn off"');
  await w.invoke('hostedPush');
  await w.invoke('hostedOn', {});
  assert.deepEqual([w.site.copy, w.site.by], [OLD, 'old'], 'nothing is sent');
  return w;
}
const later = w => { w.site.silent = false; w.kept.accountCheck.at = '2026-12-31T00:00:00Z'; };

test('scenario: the connection drops as the code is sent and nothing moved: Always on stays on, sends nothing meanwhile, and goes on by itself', async t => {
  const w = await unsure(t, 'request');
  w.site.silent = false;
  await w.invoke('hostedState');
  assert.ok(w.kept.accountCheck, 'the site may still be finishing the move: not settled in the first minute');
  later(w);
  assert.equal((await w.invoke('hostedState')).on, true);
  assert.deepEqual([w.kept.accountCheck, w.kept.hostedSearch], [null, w.before]);
  await w.invoke('hostedPush');
  assert.equal(w.site.copy.profile, 'Alex', 'its own account: sent as before');
});

test('scenario: the same, but the site did move it, and the app was started again in between: off and asked, the old copy stays', async t => {
  const w = await unsure(t, 'answer');
  later(w);
  w.restart();
  await w.pulled();
  assert.deepEqual([w.site.copy, w.kept.hostedSearch.on, w.kept.hostedSearch.copiedAt, w.kept.accountCheck], [OLD, false, '', null]);
  assert.deepEqual(await w.invoke('hostedOn', {}), {ok: false, stored: true, restore: true});
});

test('scenario: a look in the background found the move before the card was drawn again: "Delete" on the old card deletes nothing there', async t => {
  const w = await unsure(t, 'answer');
  later(w);
  w.restart();
  await w.pulled();
  assert.deepEqual([await w.invoke('hostedDelete'), w.site.deleted], [{ok: false, stored: true}, 0]);
  await w.invoke('hostedState');
  assert.equal((await w.invoke('hostedDelete')).ok, true, 'the card shows the other account now: its "Delete" means it');
  assert.equal(w.site.deleted, 1);
});

test('scenario: "Turn off" or "Delete" pressed meanwhile: owed without an answer, done on its own account, and never on the other one', async t => {
  for (const press of ['hostedOff', 'hostedDelete']) {
    const own = await unsure(t, 'request');
    assert.match((await own.invoke(press)).error, /Check your connection/);
    assert.deepEqual([own.site.deleted, own.kept.hostedSearch.deleteOwed], [0, true]);
    own.site.silent = false;
    assert.equal((await own.invoke(press)).ok, true);
    assert.deepEqual([own.site.deleted, own.kept.hostedSearch.on, own.kept.accountCheck], [1, false, null]);
    const other = await unsure(t, 'answer');
    await other.invoke(press);
    other.site.silent = false;
    assert.deepEqual(await other.invoke(press), {ok: false, stored: true});
    assert.deepEqual(await other.invoke(press), {ok: false, stored: true}, 'also a second press on the same card');
    other.restart();
    await other.pulled();
    assert.deepEqual([other.site.deleted, other.site.copy, other.kept.hostedSearch.on, other.kept.hostedSearch.deleteOwed], [0, OLD, false, false]);
  }
});

for (const [what, press] of [['an upload', 'hostedPush'], ['a delete', 'hostedOff']]) test(`scenario: ${what} is on its way when the code is entered: the code waits, so it lands on its own account and never on the other one`, async t => {
  const {site, kept, invoke} = await joining(t);
  let arrive;
  site.slow = new Promise(resolve => { arrive = resolve; });
  const push = invoke(press);
  await new Promise(resolve => setTimeout(resolve, 20));
  const join = invoke('notifyJoin', '123456');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(site.asked, undefined, 'the code is not sent yet');
  arrive();
  await push;
  const {ok, turnOnAgain} = await join;
  assert.deepEqual([ok, turnOnAgain], [true, press === 'hostedPush' ? true : undefined], 'just turned off: nothing asks to turn it on again');
  assert.deepEqual([press === 'hostedPush' ? site.landedOn : site.deletedOf, site.mine, kept.hostedSearch.on, kept.hostedSearch.copiedAt], [press === 'hostedPush' ? 'own' : 'new@example.com', true, false, '']);
});

test('scenario: an import left open whether Always on runs: a code waits for that answer, then moves this computer as any other', async t => {
  const {site, kept, invoke} = await joining(t);
  kept.hostedSearch = {...kept.hostedSearch, on: false, ask: {owed: true}};
  site.down = true;
  assert.equal((await invoke('notifyJoin', '123456')).ok, false);
  assert.deepEqual([site.asked, site.mine, !!kept.hostedSearch.ask], [undefined, false, true], 'the code was not sent, and the question stays open');
  site.down = false;
  assert.equal((await invoke('notifyJoin', '123456')).ok, true);
  assert.deepEqual([site.mine, kept.hostedSearch.on, kept.hostedSearch.ask, kept.hostedSearch.deleteOwed, site.copy], [true, false, undefined, false, OLD]);
});

test('scenario: a delete our servers have not confirmed is finished before a code moves this computer, and without it the code is not sent', async t => {
  const {site, kept, invoke} = await joining(t, {noDelete: true});
  assert.equal((await invoke('hostedOff')).ok, false);
  assert.equal(kept.hostedSearch.deleteOwed, true);
  const held = await invoke('notifyJoin', '123456');
  assert.deepEqual([held.ok, !!held.error, site.asked, site.mine, kept.hostedSearch.deleteOwed], [false, true, undefined, false, true], 'the code was not sent, and the delete is still owed');
  site.noDelete = false;
  const joined = await invoke('notifyJoin', '123456');
  assert.deepEqual([joined.ok, joined.turnOnAgain, site.mine], [true, undefined, true], 'the person had turned it off: nothing asks to turn it on again');
  assert.deepEqual([site.deleted, site.deletedOf, kept.hostedSearch.deleteOwed, site.copy], [1, 'new@example.com', false, OLD], 'the old account only');
});

test('scenario: a code that moves nothing leaves Always on as it was: a wrong one, no network, the question which computers stay, and a second one for the account it is on', async t => {
  for (const [code, more] of [['000000', {}], ['123456', {silent: true, asked: true}], ['123456', {others: true}], ['123456', {mine: true}]]) {
    const {kept, before, invoke} = await joining(t, more);
    assert.equal((await invoke('notifyJoin', code)).turnOnAgain, undefined);
    if (more.mine) assert.deepEqual([kept.hostedSearch.on, kept.hostedSearch.email, kept.hostedSearch.after], [true, ME, 9], 'its own account: it only takes the address');
    else assert.deepEqual(kept.hostedSearch, before);
  }
});

// Why (1 Jan 2027): a restore with no Always on running leaves it off here, with the time of that copy; after a code for another account that time stood for its copy too, and nobody was asked.
test('scenario: Always on is off here, but a copy was once sent: after the code of another account its copy still stays until "Replace it"', async t => {
  const {site, kept, invoke} = await joining(t);
  kept.hostedSearch.on = false;
  const joined = await invoke('notifyJoin', '123456');
  assert.deepEqual([joined.ok, joined.turnOnAgain], [true, undefined]);
  assert.deepEqual(await invoke('hostedOn', {}), {ok: false, stored: true, restore: true});
  assert.deepEqual(site.copy, OLD);
});

test('scenario: the profile was being read for our servers while the code moved this computer: that upload stops', async t => {
  const {site, invoke} = await joining(t);
  let read;
  listBoardsWith(() => new Promise(resolve => { read = resolve; }));
  t.after(() => listBoardsWith(null));
  const push = invoke('hostedPush');
  await new Promise(resolve => setImmediate(resolve));
  await invoke('notifyJoin', '123456');
  read([]);
  assert.equal((await push).skipped, true);
  assert.deepEqual(site.copy, OLD);
});

test('scenario: taking back the yes to the copy was not confirmed yet: a code waits until the old account\'s copy is deleted', async t => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  t.after(() => { delete process.env.JOBADABRA_SERVER_STORE; });
  const {site, kept, invoke} = await joining(t);
  Object.assign(kept, {storeConsent: {yes: null, owed: 5}, hostedSearch: {...kept.hostedSearch, on: false, copiedAt: ''}});
  assert.equal((await invoke('notifyJoin', '123456')).ok, false);
  assert.deepEqual([site.asked, site.mine, kept.storeConsent.owed], [undefined, false, 5], 'our site does not confirm it: the code was not sent');
  site.takesBack = true;
  assert.equal((await invoke('notifyJoin', '123456')).ok, true);
  assert.deepEqual([site.takenBackOf, site.mine, kept.storeConsent], ['new@example.com', true, null]);
});

test('scenario: "Delete server data" on a card drawn before this computer changed accounts: nothing is deleted, the phones stay, and a delete asked for while the move was open is said to be undone', async t => {
  const w = await unsure(t, 'answer'), {site, kept, invoke} = w;
  assert.equal((await invoke('hostedDelete')).ok, false, 'the site cannot be asked: owed');
  site.phonesForgotten = false;
  later(w);
  assert.deepEqual(await invoke('hostedDelete'), {ok: false, stored: true});
  assert.deepEqual([site.phonesForgotten, site.deleted, site.copy, kept.hostedSearch.deleteOwed], [false, 0, OLD, false]);
  const shown = await invoke('hostedState');
  assert.equal(shown.notDeletedThere, true);
  assert.match(model(shown).held, /^Not deleted: this computer changed accounts first/);
  assert.equal(model(shown).erase, false, 'this is the other account');
  // Back with a code for the old address: the site says it still holds that data, so the button the sentence promises is there, and the delete really clears it.
  Object.assign(site, {lost: '', silent: false, away: true, awayCopy: true});
  Object.assign(kept, {notifyJoin: {by: ['email'], email: 'new@example.com', at: new Date().toISOString()}, accountCheck: {to: 'new@example.com', from: ME, at: '2026-12-31T00:00:00Z'}});   // clock: relative the code under test compares it with its own now
  site.mine = false;
  const back = await invoke('hostedState');
  assert.deepEqual([back.notDeletedThere, back.stillHeld, model(back).erase, model(back).held], [false, true, true, '']);
  site.down = true;
  assert.equal(model(await invoke('hostedState')).erase, false, 'no answer: nothing is claimed, and it is asked again');
  site.down = false;
  assert.equal((await invoke('hostedDelete')).ok, true);
  assert.deepEqual([site.deletedOf, kept.accountLeft], ['new@example.com', null]);
  site.awayCopy = false;
  // Deleted from another computer meanwhile: only the "off" row is left there, so there is nothing to offer and nothing to say.
  Object.assign(kept, {accountLeft: {at: new Date().toISOString(), email: 'new@example.com', back: true}});   // clock: relative the code under test compares it with its own now
  site.awayRow = {state: 'off'};
  assert.equal(model(await invoke('hostedState')).erase, false);
  assert.equal(kept.accountLeft, null);
  const after = model(await invoke('hostedState'));
  assert.deepEqual([after.erase, /^Not deleted/.test(after.held)], [false, false]);
});
