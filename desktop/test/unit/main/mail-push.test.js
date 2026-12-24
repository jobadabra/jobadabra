// Guard: money, privacy — without it a changed mailbox could start paid reads in a loop or paid checks for advertising, a mail that came while a check ran could be passed over,
// or the Truto tenant could land in a log or a setting (lib/mail-push.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import {EVENTS} from '../../../lib/analytics.js';
import {arrived, newer, readAt, startMailPush, startMailPushCounts, GAP_MS, MANY_GAP_MS} from '../../../lib/mail-push.js';
import {mailArgs} from '../../../lib/pipeline-args.js';

const S = 1000, MIN = 60 * S, HOUR = 60 * MIN, T0 = Date.parse('2026-12-23T12:00:00Z');
const TENANT = 'tenant-that-is-a-secret', KEYS = {'jobadabra.gmail.truto-tenant': TENANT, 'jobadabra.gmail.truto-account': 'account-1'};
const mail = (id, ...labelIds) => ({messagesAdded: [{message: {id, threadId: id, labelIds: ['INBOX', ...labelIds]}}]});

function rig({settings = {}, awaiting = true, keys = KEYS} = {}) {
  const kept = {setupDone: true, lastMailOkAt: new Date(T0 - 2 * HOUR).toISOString(), ...settings};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const state = {now: T0, due: null, asked: [], checks: [], lines: [], events: [], busy: false, found: 0, keys: {...keys}, site: {on: true, known: false, working: true, history: '', at: '', every: 30}, lists: [], goodbye: 200, hold: null, check: {ok: true, run: {summary: 'Mail: 1 new email(s) classified, 1 update(s), 0 reminder(s) ($0.003)', updates: ['x']}}};
  startMailPushCounts((name, props) => state.events.push([name, props]));
  const push = startMailPush(storage, {
    check: async since => { state.checks.push(since); kept.lastMailOkAt = new Date(state.now).toISOString(); return state.check; }, busy: () => state.busy, awaiting: () => awaiting, lastFound: () => state.found,
    readItem: name => state.keys[name] || '', clock: () => state.now, log: (...line) => state.lines.push(line),
    ask: async (method, route, body) => {
      state.asked.push([method, route, body]);
      if (state.hold?.on === `${method} ${route}`) await state.hold.until;
      if (method === 'GET' && state.down) return {status: 0, why: state.down};
      if (method === 'GET') return {status: 200, ok: true, ...state.site};
      if (method === 'POST' && route === '/api/gmail/push') { state.site.known = true; return {status: 200, ok: true}; }
      if (method === 'DELETE') { if (state.goodbye === 200) state.site.known = false; return {status: state.goodbye}; }
      return state.lists.shift() || {status: 200, result: [mail('m1')]};
    },
    timers: {set: (fn, ms) => { state.due = {fn, at: state.now + ms}; return state.due; }, clear: id => { if (state.due === id) state.due = null; }},
  });
  const pass = async ms => { const end = state.now + ms; while (state.due && state.due.at <= end) { const {fn, at} = state.due; state.due = null; state.now = Math.max(state.now, at); await fn(); } state.now = end; };
  const changed = history => { state.site.history = history; state.site.at = new Date(state.now).toISOString(); };
  const count = (method, route) => state.asked.filter(each => each[0] === method && each[1] === route).length;
  return {kept, state, push, pass, changed, reads: () => count('POST', '/api/gmail/push/changes'), registered: () => count('POST', '/api/gmail/push')};
}
const listening = async options => { const r = rig(options); await r.pass(MIN); r.changed('1000'); await r.pass(MIN); return r; };

// 24 Dec 2026: one failed look after a start stood alone in the log, and a working push read as broken.
test('a look that fails says why, is asked again within a minute, and the log says that it answers again', async () => {
  const r = await listening();
  r.state.down = 'ENOTFOUND';
  await r.pass(MIN);
  r.state.down = '';
  await r.pass(MIN);
  const said = r.state.lines.filter(line => /answer/.test(line[1])).map(line => line.slice(1));
  assert.deepEqual(said, [['push: the site did not answer', {status: 0, why: 'ENOTFOUND'}], ['push: the site answers again', {working: true}]]);
});

test('a new mail: one read of the list and one check, within a minute; the first number only marks where to start', async () => {
  const r = await listening();
  assert.deepEqual([r.registered(), r.reads(), r.state.checks.length, r.kept.mailPush.history], [1, 0, 0, '1000']);
  r.changed('1010');
  const at = r.state.now;
  await r.pass(MIN);
  assert.deepEqual([r.reads(), r.state.checks.length, r.kept.mailPush.history], [1, 1, '1010']);
  assert.equal(r.state.asked.find(each => each[1] === '/api/gmail/push/changes')[2].start, '1000');
  assert.equal(r.state.checks[0], at - 2 * MIN, 'the check looks back from the change, not from the end of the last check');
  assert.equal(r.state.events.at(-1)[0], 'mail_push');
  assert.deepEqual([r.state.events.at(-1)[1].result, r.state.events.at(-1)[1].mails], ['checked', 1]);
  assert.ok(r.state.events.at(-1)[1].secs <= 60);
  await r.pass(HOUR);
  assert.deepEqual([r.reads(), r.state.checks.length], [1, 1], 'the same number again starts nothing');
});

test('advertising alone costs one read and no check; a mail without a tab counts as one for the person', async () => {
  const r = await listening();
  r.state.lists = [{status: 200, result: [mail('a', 'CATEGORY_PROMOTIONS'), mail('b', 'CATEGORY_SOCIAL')]}];
  r.changed('1010'); await r.pass(5 * MIN);
  assert.deepEqual([r.reads(), r.state.checks.length, r.kept.mailPush.history], [1, 0, '1010']);
  assert.deepEqual(arrived({result: [{messages: [{id: 'c'}]}]}).mails, [{id: 'c', aside: false}]);
  assert.deepEqual(arrived({historyId: '12'}).mails, [], 'nothing arrived');
  assert.equal(arrived({hello: 'world'}), null);
});

test('mail that keeps coming: at least 2 minutes between reads, half an hour after 40, and none after the site says stop', async () => {
  const r = await listening();
  for (let minute = 0, number = 2000; minute < 20; minute++) { r.changed(String(number++)); await r.pass(MIN); }
  assert.ok(r.reads() >= 5 && r.reads() <= 10, `${r.reads()} reads in 20 minutes`);
  const day = new Date(T0).toISOString().slice(0, 10);
  assert.equal(readAt(T0, {readAt: T0, day, reads: 39}, T0), T0 + GAP_MS);
  assert.equal(readAt(T0, {readAt: T0, day, reads: 40}, T0), T0 + MANY_GAP_MS);
  assert.equal(readAt(T0, {readAt: T0, day: '2026-12-22', reads: 60}, T0), T0 + GAP_MS, 'a new day starts again');
  const before = r.reads(), checks = r.state.checks.length;
  r.state.lists = [{status: 429, limit: true}];
  for (let number = 3000; number < 3300; number++) { r.changed(String(number)); await r.pass(2 * MIN); }
  assert.equal(r.reads(), before + 1, 'not asked again today');
  assert.equal(r.state.checks.length, checks);
});

test('an answer it cannot read, or a number too old for Gmail, is one ordinary check, never a second try; a list not read is asked again after the gap', async () => {
  for (const odd of [{status: 404}, {status: 200, hello: 'world'}]) {
    const r = await listening();
    r.state.lists = [odd]; r.changed('1010'); await r.pass(HOUR);
    assert.deepEqual([r.reads(), r.state.checks.length], [1, 1], JSON.stringify(odd));
    assert.ok(r.state.lines.at(-1)[2].unclear);
  }
  const r = await listening();
  r.state.lists = [{status: 502}]; r.changed('1010'); await r.pass(MIN);
  assert.deepEqual([r.reads(), r.state.checks.length], [1, 0]);
  await r.pass(3 * MIN);
  assert.deepEqual([r.reads(), r.state.checks.length], [2, 1]);
});

test('it waits for a running search or check, and a check that began after the change is enough', async () => {
  const r = await listening();
  r.state.busy = true; r.changed('1010'); await r.pass(10 * MIN);
  assert.equal(r.reads(), 0);
  r.kept.lastMailOkAt = new Date(r.state.now).toISOString(); r.state.busy = false;
  await r.pass(5 * MIN);
  assert.deepEqual([r.reads(), r.state.checks.length, r.kept.mailPush.history], [0, 0, '1010']);
});

test('nothing is asked while no application waits, Gmail checks are off, Gmail is not connected, or the twin runs', async () => {
  for (const options of [{awaiting: false}, {settings: {schedule: {mail: 0}}}, {settings: {cloud: {repo: 'a/b'}}}, {settings: {setupDone: false}}, {keys: {}}]) {
    const r = rig(options); await r.pass(2 * HOUR);
    assert.equal(r.state.asked.length, 0, JSON.stringify(options));
  }
  let started = 0;
  startMailPush({settings: () => ({})}, {twin: () => true, timers: {set: () => { started++; }, clear() {}}});
  assert.equal(started, 0);
});

test('switched off at the site: asked once an hour, nothing registered; another mailbox is registered anew and starts from its own number', async () => {
  const off = rig(); off.state.site = {on: false}; await off.pass(3 * HOUR);
  assert.ok(off.state.asked.length <= 4); assert.equal(off.registered(), 0);
  const refused = rig(); refused.state.site = {status: 404}; await refused.pass(3 * HOUR);
  assert.ok(refused.state.asked.length <= 4, 'a refusal is not asked again every 30 seconds');
  const r = await listening();
  r.state.keys['jobadabra.gmail.truto-account'] = 'account-2'; r.changed('50');
  await r.pass(7 * MIN);
  assert.deepEqual([r.registered(), r.reads(), r.kept.mailPush.history], [2, 0, '50']);
});

test('Disconnect forgets the mailbox at the site; the tenant and the account are in no log, setting or event', async () => {
  const r = await listening();
  r.changed('1010'); await r.pass(3 * MIN);
  await r.push.forget();
  assert.deepEqual(r.state.asked.at(-1).slice(0, 2), ['DELETE', '/api/gmail/push']);
  assert.equal(r.kept.mailPush.box, '');
  const registered = r.registered(); await r.pass(4 * MIN);
  assert.equal(r.registered(), registered, 'not registered again while the Disconnect runs');
  const seen = JSON.stringify([r.kept, r.state.lines, r.state.events]);
  assert.ok(!seen.includes(TENANT) && !seen.includes('account-1'));
  assert.ok(EVENTS.includes('mail_push'));
});

test('a goodbye the site did not take is owed: asked again until it does, also after a restart and with Gmail gone', async () => {
  for (const status of [0, 503]) {
    const r = await listening();
    r.state.goodbye = status;
    await r.push.forget();
    assert.deepEqual([r.kept.mailPush.owed, r.state.site.known], [true, true], `status ${status} is not a goodbye`);
    r.state.keys = {};
    await r.pass(6 * MIN);
    assert.equal(r.kept.mailPush.owed, true, 'still owed');
    r.state.goodbye = 200;
    await r.pass(6 * MIN);
    assert.deepEqual([r.kept.mailPush.owed, r.kept.mailPush.box, r.state.site.known], [false, '', false]);
    const asked = r.state.asked.length; await r.pass(HOUR);
    assert.equal(r.state.asked.length, asked, 'nothing more to say');
  }
  const restarted = rig({keys: {}, settings: {mailPush: {box: 'b', history: '1', owed: true}}});
  await restarted.pass(MIN);
  assert.deepEqual([restarted.state.asked.map(each => each[0]), restarted.kept.mailPush.owed], [['DELETE'], false]);
});

test('a Disconnect while a request is on its way: the mailbox ends forgotten and no check starts', async () => {
  const during = async (on, prepare) => {
    const r = rig();
    await prepare(r);
    let release; r.state.hold = {on, until: new Promise(resolve => { release = resolve; })};
    const passing = r.pass(MIN);
    for (let i = 0; i < 50; i++) await null;
    const forgetting = r.push.forget();
    for (let i = 0; i < 50; i++) await null;
    r.state.hold = null; release();
    await Promise.all([passing, forgetting]);
    await r.pass(MIN);
    return r;
  };
  const registering = await during('POST /api/gmail/push', async () => {});
  assert.deepEqual([registering.state.asked.map(each => each[0]), registering.state.site.known, registering.kept.mailPush.box], [['GET', 'POST', 'DELETE'], false, '']);
  const asking = await during('GET /api/gmail/push', async () => {});
  assert.deepEqual([asking.registered(), asking.state.site.known], [0, false]);
  const reading = await during('POST /api/gmail/push/changes', async r => { await r.pass(MIN); r.changed('1000'); await r.pass(MIN); r.changed('1010'); });
  assert.deepEqual([reading.reads(), reading.state.checks.length, reading.state.site.known], [1, 0, false]);
});

test('a usual check that finds mail no push announced is told once, an hour later; one that was announced is not', async () => {
  const missed = async announce => {
    const r = await listening();
    await r.pass(10 * MIN);
    r.state.found = 2; r.kept.lastMailOkAt = new Date(r.state.now).toISOString();
    await r.pass(MIN);
    if (announce) r.changed('1010');
    await r.pass(3 * HOUR);
    return r.state.events.filter(([, props]) => props.result === 'missed').length;
  };
  // The change before the check ("1000") is older than the check before it only when nothing was announced since.
  assert.equal(await missed(true), 0);
  const quiet = rig({settings: {lastMailOkAt: new Date(T0 - 2 * HOUR).toISOString()}});
  quiet.state.site.history = '900'; quiet.state.site.at = new Date(T0 - 3 * HOUR).toISOString();
  await quiet.pass(5 * MIN);
  quiet.state.found = 2; quiet.kept.lastMailOkAt = new Date(quiet.state.now).toISOString();
  await quiet.pass(3 * HOUR);
  assert.equal(quiet.state.events.filter(([, props]) => props.result === 'missed').length, 1);
});

test('Gmail numbers are compared as digits, and a push\'s check asks for mail from the earlier of the last check and the change', () => {
  assert.ok(newer('10000000000000000001', '9999999999999999999')); assert.ok(!newer('99', '100')); assert.ok(!newer('5', '5'));
  const last = T0 - HOUR, settings = {setupDone: true, lastMailOkAt: new Date(last).toISOString()}, storage = {settings: () => settings, secret: () => ''};
  const after = since => { const args = mailArgs(storage, T0, {since}); return Number(args[args.indexOf('--after') + 1]); };
  assert.equal(after(last - 5 * MIN), Math.floor((last - 5 * MIN) / 1000));
  assert.equal(after(last + 5 * MIN), Math.floor(last / 1000));
  assert.ok(!mailArgs(storage, T0).includes('--after'), 'an ordinary check is not narrowed');
});
