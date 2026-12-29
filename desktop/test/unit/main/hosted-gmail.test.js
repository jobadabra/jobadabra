// Guard: privacy — Gmail on Always on (lib/hosted-gmail.js): the Truto connection reaches our servers only while Always on runs there, the switch is on (by default) and Gmail
// is connected; the switch off or a disconnect removes it at once, and nothing else does; the cloud's decisions are applied through the engine in a private file deleted at once and removed from the
// site only once applied; the tenant is never in a log. Fakes only: no site, Keychain or engine.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {forget, isOn, pull, setOn, sync} from '../../../lib/hosted-gmail.js';
import {logTo} from '../../../lib/log.js';

const TENANT = 'T'.repeat(40) + '-tenant-secret';
const ITEMS = {'jobadabra.gmail.truto-tenant': TENANT, 'jobadabra.gmail.truto-account': 'acct-1234-abcd'};

function rig({hosted = true, settings = {}, items = ITEMS, decisions = [], applied = null} = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-hosted-gmail-'));
  const kept = {hostedSearch: {on: hosted}, ...settings};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), path: name => path.join(folder, name), secret: () => ''};
  const calls = [], engine = [];
  const call = async (_, route, options = {}) => { calls.push({route, method: options.method || 'GET', body: options.body}); return route.endsWith('/decisions') && !options.method ? {ok: true, decisions} : {ok: true}; };
  const runEngine = async args => {
    if (args[1] === 'seen') return {code: 0, stdout: '{"seen": ["18c0ffee0000abcd"]}'};
    const file = args[args.indexOf('--file') + 1];
    engine.push({args, mode: fs.statSync(file).mode & 0o777, file, body: JSON.parse(fs.readFileSync(file, 'utf8'))});
    return {code: 0, stdout: JSON.stringify({applied: applied ?? decisions.map(d => d.id)})};
  };
  return {storage, calls, engine, deps: {readItem: name => items[name] || '', runEngine, call}, folder};
}

test('on by default; on, Always on on our servers and Gmail connected: the connection and the handled ids go up, never in a log', async () => {
  const r = rig(), lines = [];
  logTo(line => lines.push(String(line)));
  try {
    assert.equal(isOn(r.storage), true);
    const done = await sync(r.storage, r.deps);
    assert.equal(done.kept, true);
    assert.deepEqual(r.calls, [{route: '/api/hosted/gmail', method: 'PUT', body: {tenant: TENANT, account: 'acct-1234-abcd', seen: ['18c0ffee0000abcd']}}]);
  } finally { logTo(null); }
  assert.ok(!lines.join('\n').includes(TENANT));
});

test('switched off, or Gmail disconnected: removed from our servers at once; Always on not on: nothing is called', async () => {
  const off = rig();
  setOn(off.storage, false);
  await sync(off.storage, off.deps);
  assert.deepEqual(off.calls.map(c => c.method), ['DELETE']);
  const gone = rig({items: {}});
  await forget(gone.storage, gone.deps);
  await sync(gone.storage, gone.deps);   // the site said so: not asked again
  assert.deepEqual(gone.calls.map(c => c.method), ['DELETE']);
  const local = rig({hosted: false});
  assert.equal((await sync(local.storage, local.deps)).skipped, true);
  assert.equal(local.calls.length, 0);
  await forget(local.storage, local.deps);
  assert.equal(local.calls.length, 0);
  assert.equal(local.storage.settings().alwaysOnGmail, undefined, 'nothing is owed where nothing is held');
});

test('a connection this Mac cannot read, as after an imported backup, removes nothing from our servers', async () => {
  for (const items of [{}, {'jobadabra.gmail.truto-tenant': TENANT}, {'jobadabra.gmail.truto-account': 'acct-1234-abcd'}]) {
    const r = rig({items, settings: {alwaysOnGmail: {on: true}}});
    assert.deepEqual(await sync(r.storage, r.deps), {ok: true, missing: true});
    assert.equal(r.calls.length, 0);
  }
});

test('a disconnect our servers did not hear is asked again until they did; connecting again ends it', async () => {
  const r = rig({items: {}}), online = r.deps.call;
  r.deps.call = async (...args) => { await online(...args); return {ok: false}; };
  await forget(r.storage, r.deps);
  await sync(r.storage, r.deps);
  r.deps.call = online;
  await sync(r.storage, r.deps);
  await sync(r.storage, r.deps);
  assert.deepEqual(r.calls.map(c => c.method), ['DELETE', 'DELETE', 'DELETE']);
  assert.equal(isOn(r.storage), true, 'the switch stays as the person left it');
  const back = rig({settings: {alwaysOnGmail: {owed: true}}});
  await sync(back.storage, back.deps);
  back.deps.readItem = () => '';
  await sync(back.storage, back.deps);
  assert.deepEqual(back.calls.map(c => c.method), ['PUT']);
});

test('the cloud\'s decisions go through the engine in a private file deleted at once; only the ids applied leave the site', async () => {
  const decisions = [{id: '1111222233334444', kind: 'Recruiter outreach'}, {id: '5555666677778888', kind: 'Other'}];
  const r = rig({decisions, applied: ['1111222233334444']});
  const done = await pull(r.storage, r.deps);
  assert.equal(done.applied, 1);
  const [{args, mode, file, body}] = r.engine;
  assert.deepEqual(args.slice(0, 2), ['src.ai.mail_cloud', 'apply']);
  assert.deepEqual(body, decisions);
  if (process.platform !== 'win32') assert.equal(mode, 0o600);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(r.calls.at(-1), {route: '/api/hosted/gmail/decisions', method: 'DELETE', body: {ids: ['1111222233334444']}});
});

test('switched off: nothing is pulled; an engine that failed removes nothing from the site', async () => {
  const off = rig({settings: {alwaysOnGmail: {on: false}}, decisions: [{id: '1111222233334444'}]});
  assert.deepEqual(await pull(off.storage, off.deps), {ok: true, applied: 0});
  assert.equal(off.calls.length, 0);
  const failed = rig({decisions: [{id: '1111222233334444'}]});
  failed.deps.runEngine = async () => ({code: 1, stdout: ''});
  await pull(failed.storage, failed.deps);
  assert.ok(!failed.calls.some(c => c.method === 'DELETE'));
});

test('Settings → Gmail → Disconnect says it to our servers as a disconnect: sync alone would remove nothing', () => {
  const handlers = fs.readFileSync(new URL('../../../lib/gmail-imap-handlers.js', import.meta.url), 'utf8');
  assert.match(handlers, /answer\?\.ok\) await hostedGmail\.forget\(storage,/);
});
