// Guard: safety, privacy — this computer's own secret (lib/device-secret.js, lib/device-proof.js): made once, never replaced while it only cannot be opened, sent to our site alone, never logged or handed on.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {deviceSecret, siteHeaders} from '../../../lib/device-secret.js';
import {prove, registerDevice} from '../../../lib/device-proof.js';
import * as github from '../../../lib/github.js';
import {call} from '../../../lib/hosted-search.js';
import {SECRET_NAMES} from '../../../lib/storage.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const KEY = 'JPF1.install-1.tok', LIB = new URL('../../../lib/', import.meta.url);
function rig({secrets = {JOBADABRA_TRIAL_KEY: KEY}, unreadable = [], answers = [200], settings = {telemetryId: 'install-1'}} = {}) {
  const kept = {...secrets}, sent = [], lines = [];
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => (unreadable.includes(name) ? '' : kept[name] || ''), setSecret: strictSetSecret((name, value) => { kept[name] = value; }), unreadableSecrets: () => unreadable, readText: () => '', keepUnopened: () => {}, path: name => `/nowhere/${name}`, writeText: () => {}, seal: text => text, sealIsReal: () => true};
  const fetcher = async (url, options = {}) => { sent.push({url: String(url), ...options}); const status = answers.length > 1 ? answers.shift() : answers[0]; if (!status) throw new Error('offline'); return new Response(JSON.stringify(status === 403 ? {ok: false, code: 'register', error: 'x'} : {ok: status === 200}), {status}); };
  let at = Date.parse('2026-12-24T10:00:00Z');
  return {storage, kept, sent, lines, settings, later: ms => { at += ms; }, answers, fetcher, go: () => registerDevice(storage, {fetcher, now: () => at, log: (...line) => lines.push(line)})};
}

test('one secret is made, kept and registered once; later requests carry it, and nothing else does', async () => {
  const w = rig();
  assert.deepEqual(await Promise.all([w.go(), w.go()]), ['registered', 'registered']);
  assert.equal(await w.go(), 'registered');
  assert.equal(w.sent.length, 1, 'registered once');
  const secret = deviceSecret(w.storage);
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.deepEqual([w.sent[0].method, w.sent[0].headers, w.sent[0].body], ['POST', {'x-api-key': KEY, 'x-device-secret': secret}, undefined]);
  assert.deepEqual(siteHeaders(w.storage, KEY), {'x-api-key': KEY, 'x-device-secret': secret});
  assert.deepEqual(siteHeaders(w.storage, 'sk-ant-own'), {'x-api-key': 'sk-ant-own'}, 'only beside the installation\'s own key');
  assert.ok(!JSON.stringify([w.lines, w.settings, w.sent[0].url]).includes(secret), 'not in a log line, a setting or an address');
  assert.ok(!JSON.stringify(github.payload({...w.storage, settings: () => ({...w.settings, cloud: {repo: 'a/b'}})})).includes(secret), 'not in the person\'s repository');
});

test('a secret that is there but cannot be opened is never replaced, and nothing is asked', async () => {
  const w = rig({secrets: {JOBADABRA_TRIAL_KEY: KEY, DEVICE_SECRET: 'sealed'}, unreadable: ['DEVICE_SECRET']});
  assert.equal(await w.go(), 'no secret');
  assert.deepEqual([w.kept.DEVICE_SECRET, w.sent.length], ['sealed', 0]);
});

test('no answer is asked again with the same secret; a refusal waits a day; without a key nothing is made', async () => {
  const w = rig({answers: [0, 503, 409, 409, 200]});
  assert.deepEqual([await w.go(), await w.go(), await w.go(), await w.go()], ['no answer', 'no answer', 'refused', 'refused']);
  assert.equal(w.sent.length, 3);
  assert.equal(new Set(w.sent.map(one => one.headers['x-device-secret'])).size, 1);
  w.later(25 * 3600 * 1000);
  assert.equal(await w.go(), 'refused');
  assert.equal(w.sent.length, 4);
  const none = rig({secrets: {}});
  assert.equal(await none.go(), 'no key');
  assert.deepEqual([none.kept, none.sent.length], [{}, 0]);
});

test('a server that wants a registered computer: it registers and asks once more; refused, the site\'s words stand', async () => {
  const w = rig({answers: [403, 200, 200]});
  assert.equal((await call(w.storage, '/api/ready/state', {fetcher: w.fetcher})).ok, true);
  assert.deepEqual(w.sent.map(one => [new URL(one.url).pathname, !!one.headers['x-device-secret']]), [['/api/ready/state', false], ['/api/install-proof', true], ['/api/ready/state', true]]);
  const no = rig({answers: [403, 409]});
  assert.deepEqual([(await call(no.storage, '/api/ready/state', {fetcher: no.fetcher})).status, no.sent.length], [403, 2]);
});

test('a registration the site no longer has is made again with the same secret, though this computer remembers it as done', async () => {
  const w = rig({answers: [200, 403, 200, 200]});
  assert.equal(await w.go(), 'registered');
  const secret = deviceSecret(w.storage);
  assert.equal((await call(w.storage, '/api/ready/state', {fetcher: w.fetcher})).ok, true);
  assert.deepEqual(w.sent.map(one => new URL(one.url).pathname), ['/api/install-proof', '/api/ready/state', '/api/install-proof', '/api/ready/state']);
  assert.ok(w.sent.every(one => one.headers['x-device-secret'] === secret));
});

test('moving to a new computer: an export with keys carries the secret beside the installation\'s key, one without keys carries neither', () => {
  const handler = fs.readFileSync(new URL('system-handlers.js', LIB), 'utf8');
  assert.match(handler, /const secrets = keys \? Object\.fromEntries\(SECRET_NAMES\.filter\(name => !name\.startsWith\('DESKTOP_AI_'\)\)/, 'the keys file holds every name but the desktop AI pairing, and only when the person ticked it');
  assert.ok(SECRET_NAMES.includes('DEVICE_SECRET') && SECRET_NAMES.includes('JOBADABRA_TRIAL_KEY'));
});

test('the class: every request to our site takes its headers from siteHeaders', () => {
  const own = ['device-secret.js', 'always-on-test-checks.js'];   // the second asks Anthropic with the person's own key
  const by = fs.readdirSync(LIB).filter(name => name.endsWith('.js') && !own.includes(name) && /'x-api-key':/.test(fs.readFileSync(new URL(name, LIB), 'utf8')));
  assert.deepEqual(by, []);
  const users = fs.readdirSync(LIB).filter(name => name.endsWith('.js') && /DEVICE_SECRET|deviceSecret\(/.test(fs.readFileSync(new URL(name, LIB), 'utf8')));
  assert.deepEqual(users.sort(), ['device-proof.js', 'device-secret.js', 'own-install.js', 'storage.js'], 'no other file reads the secret');
});

test('refused, this computer takes its own number and key, says so, and registers that; a moved account is left alone; no key, nothing is touched', async () => {
  const copy = (settings = {}) => rig({secrets: {JOBADABRA_TRIAL_KEY: KEY, ANTHROPIC_API_KEY: KEY}, settings: {telemetryId: 'install-1', notifyEmail: 'a@example.com', ...settings}});
  const site = w => { const seen = []; return {seen, fetcher: async (url, options = {}) => { const path = new URL(url).pathname, key = options.headers?.['x-api-key'] || ''; seen.push(path);
    if (path !== '/api/install-proof') return Response.json({ok: true, token: 'fresh'});
    return Response.json({ok: !key.includes('install-1')}, {status: key.includes('install-1') ? 409 : 200}); }}; };
  const w = copy(), s = site(w);
  await prove(w.storage, {fetcher: s.fetcher, log: () => {}});
  assert.notEqual(w.settings.telemetryId, 'install-1');
  assert.deepEqual([w.settings.ownNumber, w.settings.notifyEmail, w.settings.deviceProof.state], [true, undefined, 'registered']);
  assert.equal(w.kept.JOBADABRA_TRIAL_KEY, `JPF1.${w.settings.telemetryId}.fresh`);
  assert.equal(w.kept.ANTHROPIC_API_KEY, w.kept.JOBADABRA_TRIAL_KEY, 'Built-in AI goes on working');
  for (const settings of [{store: 'server'}, {serverMove: {state: 'moving'}}]) {
    const moved = copy(settings);
    await prove(moved.storage, {fetcher: site(moved).fetcher, log: () => {}});
    assert.deepEqual([moved.settings.telemetryId, moved.kept.JOBADABRA_TRIAL_KEY], ['install-1', KEY]);
  }
  const offline = copy();
  await prove(offline.storage, {fetcher: async url => (new URL(url).pathname === '/api/install-proof' ? Response.json({ok: false}, {status: 409}) : Response.json({ok: false}, {status: 429})), log: () => {}});
  assert.deepEqual([offline.settings.telemetryId, offline.settings.notifyEmail, offline.kept.JOBADABRA_TRIAL_KEY], ['install-1', 'a@example.com', KEY]);
});
