// Guard: privacy, safety — without it a phone nobody allowed could open a person's job lists, a disconnected one could open the next copy, or a disconnect could be reported as done while our server never heard of it (lib/phone-link.js).
// The site and the phone are stand-ins (the real ones: jobadabra-web api/phone-copy.js, jobadabra-phone lib/connection.mjs). Every job, phone and key is made up; no Keychain, no network.
import assert from 'node:assert/strict';
import {createDecipheriv, createECDH, createHash, createHmac, hkdfSync, randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {READ_MS, createPhoneLink, lockCopy} from '../../../lib/phone-link.js';

const JOBS = {jobs: [{role: 'Office Assistant', company: 'Practice Co'}]}, hash = (...parts) => createHash('sha256').update(Buffer.concat(parts.map(part => Buffer.from(part)))).digest();
function open(sealed, key, about) { const all = Buffer.from(sealed, 'base64'), cipher = createDecipheriv('aes-256-gcm', key, all.subarray(0, 12)).setAAD(Buffer.from(about)).setAuthTag(all.subarray(-16)); return Buffer.concat([cipher.update(all.subarray(12, -16)), cipher.final()]); }

function world() {
  const w = {now: 1_800_000_000_000, down: false, files: new Map(), phones: [], copy: null, calls: [], link: '', twin: false, lists: JOBS, key: true};
  const storage = {readText: name => w.files.get(name) || '', writeText: (name, text) => w.files.set(name, text), seal: text => Buffer.from(text).toString('base64'), unseal: text => { if (w.broken) throw new Error('cannot open'); return Buffer.from(text, 'base64').toString(); }};
  const call = async (_, route, {method, body}) => {
    const path = route.replace('/api/app/phone/', ''); w.calls.push(`${method} ${path.split('?')[0]}`);
    if (w.down) return {ok: false, error: 'offline', ...(w.down === 404 ? {status: 404} : {})};
    if (path === 'link') { w.link = randomBytes(32).toString('base64url'); return {ok: true, link: w.link, ends: new Date(w.now + 600_000).toISOString()}; }
    if (method === 'DELETE' && path === 'all') { w.phones = []; w.copy = null; return {ok: true}; }
    if (method === 'DELETE') { w.phones = w.phones.filter(one => one.id !== path.split('id=')[1]); return {ok: true}; }
    if (path === 'copy') { if (w.copy && body.n <= w.copy.n) return {ok: false, status: 409, error: 'older', n: w.copy.n}; w.copy = body; for (const one of w.phones) if (body.locks[one.id]) Object.assign(one, {lock: body.locks[one.id], key: body.key, later: true}); return {ok: true}; }
    if (method === 'GET') return {ok: true, phones: w.phones.map(({id, model, pledge, hello, keys, allowed}) => ({id, model, pledge, hello, keys, allowed}))};
    const one = w.phones.find(phone => phone.id === body.id);
    if (body.hello) one.hello = body.hello; else Object.assign(one, {lock: body.lock, key: body.key, allowed: 'now'});
    return {ok: true};
  };
  w.app = createPhoneLink({storage, lists: async () => w.lists, call, now: () => w.now, twin: () => w.twin, hasKey: () => w.key});
  /** A phone reads the code and asks. */
  w.scans = (text, id = `phone-${w.phones.length + 1}-${w.calls.length}`) => { const secret = text.split('.')[1], agree = createECDH('prime256v1'), shown = Buffer.concat([agree.generateKeys(), createECDH('prime256v1').generateKeys(), randomBytes(32)]);
    const one = {id, model: 'iPhone17,3', secret, agree, shown, pledge: hash('jobadabra pledge 1', shown).toString('base64'), hello: null, keys: null, allowed: null}; w.phones.push(one); return one; };
  w.shows = one => { one.keys = Buffer.concat([one.shown, createHmac('sha256', Buffer.from(one.secret, 'base64url')).update('jobadabra proof 1').update(Buffer.from(one.hello, 'base64')).update(one.shown).digest()]).toString('base64'); };
  /** The copy as this phone can open it, or a throw. */
  w.reads = (one, copy = w.copy) => { const about = `jobadabra lock 1 ${one.id} ${one.key}`, key = open(one.lock, Buffer.from(hkdfSync('sha256', one.agree.computeSecret(one.hello, 'base64'), one.later ? '' : Buffer.from(one.secret, 'base64url'), about, 32)), about); return JSON.parse(open(copy.copy, key, `jobadabra copy 1 ${copy.key} ${copy.n}`)); };
  w.connects = async () => { const {text} = await w.app.begin(1), one = w.scans(text); await w.app.look(); w.shows(one); const seen = await w.app.look(); w.now += READ_MS; assert.equal((await w.app.allow(seen.id)).ok, true); return one; };
  return w;
}

test('a phone that scanned the code gets the lists after Allow, and only locked text left this computer', async () => {
  const w = world(), one = await w.connects();
  assert.deepEqual(w.reads(one), JOBS);
  assert.ok(!JSON.stringify([w.copy, w.phones.map(({agree: _, ...rest}) => rest)]).includes('Practice'));
  assert.deepEqual(w.app.view().phones.map(({id, model}) => [id, model]), [[one.id, 'iPhone17,3']]);
  assert.ok(!JSON.stringify(w.app.view()).includes(one.secret));
  assert.ok(![...w.files.values()].some(text => Buffer.from(text, 'base64').toString().includes(one.secret)), 'the code\'s secret is not kept');
  assert.deepEqual(w.copy.locks, {}, 'its first lock is left alone: only that one proves this computer');
});
test('Allow counts only for the number on the screen, after it could be read', async () => {
  const w = world(), {text} = await w.app.begin(1), one = w.scans(text);
  assert.equal((await w.app.allow(one.id)).ok, false, 'nothing shown yet');
  await w.app.look(); w.shows(one);
  const seen = await w.app.look(); assert.deepEqual([seen.step, seen.ready], ['number', false]);
  assert.equal((await w.app.allow(one.id)).ok, false, 'too early'); assert.equal((await w.app.allow('another')).ok, false);
  w.now += READ_MS; assert.equal((await w.app.look()).ready, true);
  assert.equal((await w.app.allow(one.id)).ok, true);
});
test('no yes, no code; a phone that does not know this code, or got another key, is never shown', async () => {
  const w = world(); assert.equal((await w.app.begin(undefined)).error, 'consent'); assert.deepEqual(w.calls, []);
  for (const change of [one => { one.secret = randomBytes(32).toString('base64url'); }, one => { const other = createECDH('prime256v1'); one.hello = other.generateKeys('base64'); }]) {
    const {text} = await w.app.begin(1), one = w.scans(text); await w.app.look(); change(one); w.shows(one);
    assert.deepEqual(await w.app.look(), {step: 'refused'}); assert.equal(w.phones.length, 0); assert.equal((await w.app.allow(one.id)).ok, false);
  }
});
test('a phone only the site calls allowed gets no lock, and is removed', async () => {
  const w = world(), one = await w.connects(), strange = w.scans('x.y', 'strange'); Object.assign(strange, {allowed: 'now', hello: one.hello});
  await w.app.send(); assert.ok(!('strange' in w.copy.locks));
  await w.app.settle(); assert.deepEqual(w.phones.map(phone => phone.id), [one.id]);
});
test('a disconnected phone cannot open the next copy; the one that stays can', async () => {
  const w = world(), a = await w.connects(), b = await w.connects(), before = w.copy.key;
  assert.deepEqual(await w.app.disconnect(a.id), {ok: true, told: true});
  assert.notEqual(w.copy.key, before); assert.deepEqual(w.reads(b), JOBS); assert.throws(() => w.reads(a));
  b.gone = w.phones.splice(0); await w.app.settle();
  assert.deepEqual(w.app.view().phones, [], 'the phone disconnected itself');
});
test('without a network a disconnect holds here at once, says so, and is told later, also after a restart', async () => {
  const w = world(), one = await w.connects(); w.down = true;
  assert.deepEqual(await w.app.disconnect(one.id), {ok: true, told: false});
  assert.deepEqual([w.app.view().phones, w.app.view().telling, w.phones.length], [[], true, 1]);
  w.down = false; await w.app.settle();
  assert.deepEqual([w.app.view().telling, w.phones.length], [false, 0]);
});
test('"Delete everything" leaves nothing, also when the kept file cannot be opened, and is asked again until it is done', async () => {
  const w = world(); await w.connects(); w.broken = true;
  assert.deepEqual([w.app.view().ok, w.app.view().phones], [false, []]);
  await assert.rejects(w.app.settle(), 'not taken for "no phones"');
  w.down = true; await w.app.forgetAll().catch(() => {}); w.broken = false; assert.equal(w.app.view().telling, true);
  w.down = false; await w.app.settle(); assert.deepEqual([w.phones, w.copy, w.app.view().telling], [[], null, false]);
});
test('a copy number the site has already is passed; one from far ahead is not followed', async () => {
  const w = world(); await w.connects(); w.copy.n = w.now + 5000; assert.equal((await w.app.send()).ok, true); assert.equal(w.copy.n, w.now + 5001);
  w.copy.n = Number.MAX_SAFE_INTEGER - 1; assert.equal((await w.app.send()).ok, false);
});
test('Cancel and "They don\'t match" end the request at the site; at most three phones; the twin asks for nothing', async () => {
  const w = world(), {text} = await w.app.begin(1); w.scans(text); await w.app.look(); await w.app.refuse(); assert.equal(w.phones.length, 0);
  for (let n = 0; n < 3; n++) await w.connects(); assert.equal((await w.app.begin(1)).error, 'too_many');
  const t = world(); t.twin = true; assert.equal((await t.app.begin(1)).ok, false); assert.deepEqual(t.calls, []);
});
test('the length of a copy says little, and one that is too large is refused', () => {
  const key = {name: 'k', bytes: randomBytes(32).toString('base64')};
  assert.equal(lockCopy({a: 1}, key, 1).length, lockCopy({a: 'x'.repeat(9000)}, key, 1).length);
  assert.throws(() => lockCopy({a: 'x'.repeat(1_000_001)}, key, 1), /too large/);
});
test('a new copy goes only when the lists changed, or after a week; lists not read yet never replace the phone\'s', async () => {
  const w = world(), one = await w.connects(), first = w.copy.n; w.now += 60_000;
  w.lists = {...JOBS, made: 'later'}; assert.equal((await w.app.sync()).sent, false); assert.equal(w.copy.n, first);
  w.lists = {jobs: []}; assert.equal((await w.app.sync()).sent, true); assert.deepEqual(w.reads(one), {jobs: []});
  w.now += 8 * 86400_000; assert.equal((await w.app.sync()).sent, true);
  const last = w.copy.n; w.lists = null; w.now += 60_000; assert.equal((await w.app.sync()).ok, false); assert.equal(w.copy.n, last);
});
test('a first copy that did not go out is sent by the next look', async () => {
  const w = world(); w.lists = null; await w.connects(); assert.equal(w.copy, null); w.lists = JOBS; assert.equal((await w.app.sync()).sent, true); assert.deepEqual(w.reads(w.phones[0]), JOBS);
});
test('"Delete everything" of a person who never connected a phone is asked once and leaves no debt, whatever the site says', async () => {
  for (const down of [true, 404, false]) {
    const w = world(); w.down = down; await w.app.forgetAll();
    assert.equal(w.app.view().telling, false); assert.equal(w.files.size, 0); await w.app.settle(); assert.deepEqual(w.calls, ['DELETE all']);
  }
});
test('once a code was made the delete is owed: a 404 does not count as done, a missing install key ends it', async () => {
  const w = world(); await w.app.begin(1); w.down = 404; assert.equal((await w.app.forgetAll()).told, false); assert.equal(w.app.view().telling, true);
  w.key = false; await w.app.settle(); assert.equal(w.app.view().telling, false);
  const calls = w.calls.length; await w.app.settle(); assert.equal(w.calls.length, calls);
});
