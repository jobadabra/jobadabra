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

const ME = 'alex@example.com', KEY = `JPF1.install-0002.${'a'.repeat(32)}`;
const OLD = {profile: 'Alex, a nurse in Bern', search: {target_roles: ['nurse']}};

/** The new computer (`files` are what it has) and the site: `held.copy` is the stored copy, `held.by` the computer that searches; `down` = the site answers 503 to questions. */
function world(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-journey-')), kept = {apply: {mode: 'auto'}}, handles = new Map(), at = name => path.join(dir, name || '');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {dir, path: (...parts) => path.join(dir, ...parts), settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'ANTHROPIC_API_KEY' ? KEY : ''), setSecret: () => {}, secretsPresent: () => ({}),
    readText: name => { try { return fs.readFileSync(at(name), 'utf8'); } catch { return ''; } }, writeText: (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); }};
  for (const [name, text] of Object.entries(files)) storage.writeText(name, text);
  const site = {copy: structuredClone(OLD), by: 'old', down: false, restore: true, mine: false, kept};
  const answer = {
    'GET /api/hosted/restore': () => [site.restore ? 401 : 404, {ok: false}],
    'POST /api/hosted/restore/start': () => [200, {ok: true, minutes: 10}],
    'POST /api/hosted/restore/verify': body => (body.code === '123456' ? [200, {ok: true, minutes: 15}] : [400, {ok: false, error: 'wrong', left: 4}]),
    'POST /api/hosted/restore/take': () => [200, {ok: true, found: true, copiedAt: '2026-12-28T15:40:00Z', config: site.copy, jobs: 0}],
    'GET /api/hosted/schedule': () => (site.down ? [503, {}] : [200, {ok: true, schedule: {state: 'on'}}]),
    'PUT /api/hosted/schedule': () => { site.by = 'new'; return [200, {ok: true}]; },
    'PUT /api/hosted/config': body => { site.copy = body; return [200, {ok: true}]; },
    'PUT /api/account/email': ({email}) => (email === ME && !site.mine ? [409, {ok: false, error: 'taken'}] : [200, {ok: true, email, confirmed: true}]),
    'POST /api/account/email/join': () => [200, {ok: true, minutes: 10}],
    'GET /api/account/email': () => (site.silent && site.asked ? [503, {}] : [200, {ok: true, email: site.mine ? ME : 'new@example.com'}]),
    'POST /api/account/email/join/verify': ({code, stop}) => {
      site.asked = structuredClone(site.kept.hostedSearch || null);   // what is on the disk while the code is on its way
      if (code !== '123456') return [400, {ok: false, error: 'wrong', left: 4}];
      if (site.others && !stop) return [409, {ok: false, error: 'choose', full: false, installs: []}];
      if (site.lost !== 'request') site.mine = true;
      return site.lost ? [503, {}] : [200, {ok: true}];
    },
    'GET /api/hosted/inbox': () => [200, {ok: true, matches: []}],
  };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const [status, body] = answer[`${init.method || 'GET'} ${new URL(url).pathname}`]?.(init.body ? JSON.parse(init.body) : null) || [404, {}];
    return Response.json(body, {status});
  });
  registerNotifyHandlers({ipcMain: {handle: (name, run) => handles.set(name, run)}, storage, DEMO: false, log: () => {}});
  registerHostedHandlers({DEMO: false, dialog: {}, engine: async () => ({code: 0, stdout: ''}), getWindow: () => null, ipcMain: {handle: (name, run) => handles.set(name, run)}, powerMonitor: null, storage, toWindow: () => {}});
  return {kept, site, storage, invoke: (name, ...args) => handles.get(name)({}, ...args)};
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
test('scenario: the answer to the right code is lost: nothing goes over the old copy, whether or not the site can say where this computer is now', async t => {
  for (const [more, ok] of [[{lost: 'answer'}, true], [{lost: 'answer', silent: true}, false], [{lost: 'request'}, false]]) {   // the last: the site may still finish after the app stopped waiting
    const {site, kept, invoke} = await joining(t, more);
    const joined = await invoke('notifyJoin', '123456');
    assert.deepEqual([joined.ok, joined.turnOnAgain], [ok, true]);
    assert.deepEqual([site.asked.on, site.asked.copiedAt], [false, ''], 'the app closed in this moment asks before the next "Turn on"');
    await invoke('hostedPush');
    assert.deepEqual([site.copy, kept.hostedSearch.on], [OLD, false]);
  }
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
