// "Turn off and delete" that our servers did not finish, with the account's copy there (lib/hosted-search.js, lib/hosted-handlers.js, lib/store-consent.js, lib/store-run.js), pressed through the window's own calls. The site is a fake.
// Why (31 Dec 2026, second reading of #5549): the delete failed, and at the next copy round the jobs were sent again; and a copy agreed to meanwhile would have been wiped by the old delete.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {leftThere} from '../lib/account-move.js';
import {registerHostedHandlers} from '../lib/hosted-handlers.js';
import {registerNotifyHandlers} from '../lib/notify-handlers.js';
import {WORDS_VERSION} from '../lib/store-consent.js';
import {pushStore} from '../lib/store-push.js';
import {createStoreRun} from '../lib/store-run.js';

const AT = '2026-12-31T10:00:00.000Z', settled = async () => { for (let n = 0; n < 40; n++) await new Promise(done => setImmediate(done)); };
function world(t) {
  process.env.JOBADABRA_SERVER_STORE = '1';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delete-owed-')), handles = new Map(), at = name => path.join(dir, name || '');
  t.after(() => { delete process.env.JOBADABRA_SERVER_STORE; fs.rmSync(dir, {recursive: true, force: true}); });
  t.mock.timers.enable({apis: ['setInterval']});
  const kept = {hostedSearch: {on: true, email: 'alex@example.com', hoursHeld: 24}, storeConsent: {yes: {version: WORDS_VERSION, at: AT, account: 'alex@example.com'}}, storeCopiedAt: AT};
  const secrets = {};
  const storage = {dir, path: (...parts) => path.join(dir, ...parts), settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), setSecret: (name, value) => { secrets[name] = value; }, secret: name => (secrets[name] ? secrets[name] : name === 'ANTHROPIC_API_KEY' ? `JPF1.install-0002.${'a'.repeat(32)}` : ''), secretsPresent: () => ({}),
    readText: name => { try { return fs.readFileSync(at(name), 'utf8'); } catch { return ''; } }, writeText: (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); }};
  const site = {down: true, agreedAt: AT, rows: 0, deletes: 0, answer: 'ok', gate: null, schedule: {state: 'on'}, ages: [], takeBacks: [], offs: 0, says: null, saysConsent: null, who: null};
  const consent = () => ({ok: true, store: {open: true, version: WORDS_VERSION, agreed: !!site.agreedAt, agreedAt: site.agreedAt}});
  const answer = {
    // The consent goes first at our site; then its store is emptied, and that is what fails while `down`.
    'DELETE /api/hosted/data': async ({age}) => { site.deletes++; site.ages.push(age); if (site.says) return site.says; await site.gate; site.agreedAt = ''; return site.down ? [503, {ok: false, error: 'later'}] : [200, {ok: true, everything: true, receipt: 'r-1'}]; },
    'GET /api/account/email': () => site.who || [200, {ok: true, email: null}], 'POST /api/account/email/join/verify': () => { site.joined = true; return [200, {ok: true}]; }, 'PUT /api/account/email': () => [200, {ok: true, email: 'new@example.com', confirmed: true}], 'POST /api/account/language': () => [200, {ok: true}],
    'DELETE /api/store/consent': ({age}) => (site.ages.push(age), site.takeBacks.push(age), site.saysConsent) || (site.down ? [503, {ok: false}] : [200, {ok: true}]),
    'GET /api/store/consent': () => (site.saysConsent?.[0] === 401 ? site.saysConsent : [200, consent()]), 'POST /api/install-proof': () => [200, {ok: true}],
    'PUT /api/store/consent': () => { site.agreedAt = AT; return [200, {ok: true, agreedAt: AT}]; },
    'POST /api/store/sync': body => { site.rows += body.ops.length; return [200, {ok: true, results: body.ops.map(op => ({opId: op.opId, status: site.answer, rev: 1, id: op.id}))}]; },
    'PUT /api/hosted/schedule': ({on}) => { if (!on) site.offs++; return [200, {ok: true}]; }, 'GET /api/hosted/schedule': () => [200, {ok: true, schedule: site.schedule}], 'PUT /api/hosted/config': () => [200, {ok: true}], 'GET /api/hosted/inbox': () => [200, {ok: true, matches: []}],
  };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const [status, body] = await answer[`${init.method || 'GET'} ${new URL(url).pathname}`]?.(init.body ? JSON.parse(init.body) : null) || [404, {}];
    return Response.json(body, {status});
  });
  const copy = createStoreRun(storage, {log: () => {}, parts: {readTables: async () => ({store: 's1', applications: [], matches: [{id: 'm1', url: 'https://jobs.example/1', url_key: 'jobs.example/1', title: 'Nurse'}]}), pushStore}});
  const start = () => registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => handles.set(name, run)}, powerMonitor: null, storage, toWindow: () => {}, storeRun: copy});
  start();
  registerNotifyHandlers({ipcMain: {handle: (name, run) => handles.set(name, run)}, storage, DEMO: false, log: () => {}});
  return {kept, site, copy, restart: async () => { start(); await settled(); }, hours: async () => { t.mock.timers.tick(6 * 3600_000); await settled(); }, invoke: (name, ...args) => handles.get(name)({}, ...args)};
}

test('scenario: "Turn off and delete" fails: nothing more is sent, no new copy is offered, and the next start finishes the delete', async t => {
  const {kept, site, copy, restart, hours, invoke} = world(t);
  await copy.run();
  const sent = site.rows;
  assert.ok(sent > 0, 'the jobs were being copied');
  assert.equal((await invoke('hostedOff')).ok, false);
  await copy.run();
  assert.deepEqual([site.rows, copy.state().copiedAt, (await invoke('storeConsentHeld')).owed], [sent, null, true]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok, site.agreedAt], [false, false, ''], 'no new copy for the old delete to take');
  site.down = false;
  const asked = site.deletes;
  await hours();
  assert.equal(site.deletes, asked, 'not while the app runs: another computer may have agreed to a new copy since');
  await restart();
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.on, (await invoke('storeConsentHeld'))], [false, false, {at: '', owed: false}]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [true, true], 'then a new copy may be kept');
  const deletes = site.deletes;
  await restart();
  assert.deepEqual([site.deletes, site.agreedAt], [deletes, AT], 'and nothing deletes that one');
});

test('scenario: Always on turned on again while a late delete is on its way: it waits for the delete, so what is sent then stays', async t => {
  const {kept, site, restart, invoke} = world(t);
  await invoke('hostedOff');
  site.down = false;
  let finish = null;
  site.gate = new Promise(done => { finish = done; });
  await restart();
  const on = invoke('hostedOn', {email: 'alex@example.com', replace: true});
  await settled();
  finish();
  assert.equal((await on).ok, true);
  await settled();   // whatever the delete still does
  assert.deepEqual([site.deletes, kept.hostedSearch.deleteOwed, kept.hostedSearch.on], [2, false, true], 'the delete did not switch it off afterwards');
});

test('scenario: our servers answer "busy" for the rows: the last-copied time stays as it was', async t => {
  const {site, copy} = world(t);
  site.answer = 'busy';
  await copy.run();
  assert.deepEqual([site.rows > 0, copy.state().copiedAt], [true, AT]);
});

// Server store's reading of #5549 (31 Dec 2026): "last copied" kept the old copy's time over a new one with nothing in it.
test('scenario: deleted, then agreed again: until the first round has ended the card says that nothing is copied yet', async t => {
  const {site, copy, invoke} = world(t);
  site.down = false;
  assert.equal(copy.state().copiedAt, AT);
  assert.equal((await invoke('storeConsentWithdraw')).ok, true);
  site.answer = 'busy';   // the first round does not end well
  assert.equal((await invoke('storeConsentGive')).ok, true);
  await copy.run();
  assert.deepEqual(copy.state(), {stopped: null, copiedAt: null, failed: true});   // and that the try did not get through (1 Jan 2027)
  site.answer = 'ok';
  await copy.run();
  assert.ok(copy.state().copiedAt);
  assert.equal(copy.state().failed, undefined);
});

test('scenario: Always on was never on here: "Turn off" asks our servers nothing, so the copy and its yes stay', async t => {
  const {kept, site, copy, invoke} = world(t);
  Object.assign(kept.hostedSearch, {on: false});
  assert.equal((await invoke('hostedOff')).ok, true);
  assert.deepEqual([site.deletes, site.agreedAt, copy.state().copiedAt, (await invoke('storeConsentHeld')).owed], [0, AT, AT, false]);
});

// Where #5547 and #5549 meet: an import sets an owed delete aside until our site answers.
test('scenario: an import brings back a delete still owed: no copy is sent or offered until our site answered, then the delete is finished first', async t => {
  const {kept, site, copy, restart, invoke} = world(t);
  kept.hostedSearch = {on: false, deleteOwed: false, email: 'alex@example.com', ask: {owed: true}};
  await copy.run();
  assert.deepEqual([site.rows, await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [0, false, false]);
  site.down = false;
  site.schedule = null;   // our site: Always on does not run
  await restart();
  assert.deepEqual([site.deletes, kept.hostedSearch.ask, kept.hostedSearch.deleteOwed], [1, undefined, false]);
  assert.deepEqual([await invoke('storeConsentOpen'), (await invoke('storeConsentGive')).ok], [true, true], 'then a new copy may be kept');
});

// Why (31 Dec 2026, Server store's reading of #5549): a delete pressed offline here reached our site after another computer had agreed to a new copy, and took that copy.
const HOUR = 3600, LATER = '2026-12-31T12:00:00.000Z';
test('scenario: a delete that reaches our site late says how long ago it was asked; a copy and Always on chosen since stay, and nobody is told "deleted"', async t => {
  const {kept, site, restart, invoke} = world(t);
  assert.equal((await invoke('hostedOff')).ok, false);
  assert.equal(site.ages.at(-1), 0, 'a fresh press: delete all of it');
  kept.hostedSearch.deleteAskedAt -= HOUR * 1000;
  await restart();
  assert.ok(site.ages.at(-1) >= HOUR && site.ages.at(-1) < HOUR + 60, 'still our site is down: the first press counts, not the last try');
  Object.assign(site, {agreedAt: LATER, offs: 0, says: [200, {ok: true, everything: false, kept: ['copy', 'alwaysOn'], receipt: 'r-2'}]});
  await restart();
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.deletedAt || '', kept.hostedSearch.on, site.offs], [false, '', false, 0]);
  assert.deepEqual(await invoke('storeConsentHeld'), {at: LATER, owed: false}, 'the card shows the copy that is there');
});

test('scenario: the copy taken back while our site is down, and agreed to again on another computer: that yes is taken over, not taken back', async t => {
  const {kept, site, invoke} = world(t);
  assert.equal((await invoke('storeConsentWithdraw')).ok, false);
  kept.storeConsent.owed -= HOUR * 1000;
  Object.assign(site, {agreedAt: LATER, saysConsent: [200, {ok: true, kept: ['copy']}]});
  assert.deepEqual(await invoke('storeConsentHeld'), {at: LATER, owed: false});
  assert.ok(site.ages.at(-1) >= HOUR);
  await invoke('storeConsentOpen');
  assert.deepEqual(kept.storeConsent.yes, {version: WORDS_VERSION, at: LATER});
});

// Why (1 Jan 2027, Coordinator and Bug fixes' probes): an owed delete stops a mailed code (#5581), so a computer our site has no account for could never join one again.
const UNKNOWN = [401, {ok: false, error: 'unauthorized'}];
const join = async (kept, invoke) => { kept.notifyJoin = {by: ['email'], email: 'new@example.com', at: new Date().toISOString()}; return invoke('notifyJoin', '123456'); };

test('scenario: a computer taken off its account: nothing is called deleted, both debts end, and a mailed code still joins an account', async t => {
  const {kept, site, invoke} = world(t);
  kept.hostedSearch.copiedAt = AT;
  site.says = site.saysConsent = UNKNOWN;
  const back = await invoke('storeConsentWithdraw');
  assert.deepEqual([back.ok, back.left], [false, true]);
  const off = await invoke('hostedOff');
  assert.deepEqual([off.ok, off.left, kept.hostedSearch.on, kept.hostedSearch.deleteOwed, kept.storeConsent.owed, kept.hostedSearch.deletedAt || ''], [false, true, false, false, 0, '']);
  assert.deepEqual(await invoke('storeConsentHeld'), {at: '', owed: false});
  assert.deepEqual(await join(kept, invoke), {ok: true});
  assert.ok(site.joined && kept.accountLeft?.at, 'the card goes on saying what was left there');
  assert.equal(kept.accountLeft.removed, true, 'taken off, not moved: the card says this computer is no longer on that account');
  site.says = site.saysConsent = null;
  assert.equal((await invoke('hostedOn', {email: 'new@example.com', replace: true})).ok, true);
});

test('scenario: a new computer after an import with a delete still owed: our site knows no such computer, the mailed code goes out and Always on can be turned on', async t => {
  const {kept, site, restart, invoke} = world(t);
  kept.hostedSearch = {on: false, deleteOwed: false, email: 'alex@example.com', ask: {owed: true}};
  kept.storeConsent = {yes: null, owed: Date.now() - HOUR * 1000};
  Object.assign(site, {down: false, schedule: null, says: UNKNOWN, saysConsent: UNKNOWN});
  await restart();
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.ask, kept.storeConsent.owed, kept.hostedSearch.deletedAt || ''], [false, undefined, 0, '']);
  assert.deepEqual(await join(kept, invoke), {ok: true});
  site.says = site.saysConsent = null;
  assert.equal((await invoke('hostedOn', {email: 'new@example.com', replace: true})).ok, true);
});

// The retry before a code keeps the first press's time, and `kept` with `everything: false` (the exact answer of the site's switch-on branch) is done: not owed, not asked again.
test('scenario: asked an hour ago, chosen on another computer since: the retry before a mailed code says how long ago, and what was chosen since stays', async t => {
  const {kept, site, restart, invoke} = world(t);
  await invoke('hostedOff');
  kept.hostedSearch.deleteAskedAt -= HOUR * 1000;
  Object.assign(site, {agreedAt: LATER, offs: 0, says: [200, {ok: true, everything: false, kept: ['copy', 'alwaysOn'], receipt: {objects: 0, inbox: 0, runs: 0, schedules: 0}}], saysConsent: null});
  kept.storeConsent = {yes: null, owed: 0};
  assert.deepEqual(await join(kept, invoke), {ok: true});
  assert.ok(site.ages.at(-1) >= HOUR, 'the first press counts');
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.deletedAt || '', site.offs], [false, '', 0]);
  const deletes = site.deletes;
  await restart();
  assert.equal(site.deletes, deletes, 'not asked again');
});

test('scenario: a delete owed by an older version, without its time: it goes as asked now, and that time is kept for the next tries', async t => {
  const {kept, site, restart} = world(t);
  kept.hostedSearch = {...kept.hostedSearch, on: false, deleteOwed: true};
  await restart();
  assert.equal(site.ages.at(-1), 0);
  const noted = kept.hostedSearch.deleteAskedAt;
  assert.ok(noted);
  kept.hostedSearch.deleteAskedAt = noted - HOUR * 1000;
  await restart();
  assert.ok(site.ages.at(-1) >= HOUR);
  assert.equal(kept.hostedSearch.deleteAskedAt, noted - HOUR * 1000);
});

test('scenario: a delete refused with no word that this computer has no account (a key problem passing by) stays owed, both of them, and is finished later', async t => {
  for (const who of [UNKNOWN, [503, {ok: false}], [200, {ok: true, email: 'alex@example.com'}]]) {
    const {kept, site, restart, invoke} = world(t);
    Object.assign(site, {says: UNKNOWN, saysConsent: UNKNOWN, who});
    assert.equal((await invoke('storeConsentWithdraw')).ok, false);
    const off = await invoke('hostedOff');
    assert.deepEqual([off.ok, off.left, kept.hostedSearch.on, kept.hostedSearch.deleteOwed, !!kept.storeConsent.owed, kept.hostedSearch.deletedAt || ''], [false, undefined, false, true, true, ''], JSON.stringify(who));
    Object.assign(site, {says: null, saysConsent: null, down: false});
    await restart();
    assert.deepEqual([kept.hostedSearch.deleteOwed, kept.storeConsent.owed], [false, 0], 'the key passed: finished');
    t.mock.restoreAll(); t.mock.timers.reset();
  }
});

test('scenario: taken off its account, joined to another, then back on the first: the note is there, the take-back is told once with its first time, and a copy agreed to since stays', async t => {
  const {kept, site, restart, invoke} = world(t);
  Object.assign(site, {says: UNKNOWN, saysConsent: UNKNOWN, down: false});
  assert.equal((await invoke('storeConsentWithdraw')).left, true);
  await invoke('hostedOff');
  assert.deepEqual([kept.accountLeft.email, kept.accountLeft.copy], ['alex@example.com', true]);
  kept.accountLeft.asked -= HOUR * 1000;   // an hour passes
  assert.deepEqual(await join(kept, invoke), {ok: true});
  assert.deepEqual([kept.accountLeft.email, kept.accountLeft.back], ['alex@example.com', false]);
  Object.assign(site, {says: null, saysConsent: [200, {ok: true, kept: ['copy']}], agreedAt: LATER, takeBacks: []});
  kept.notifyJoin = {by: ['email'], email: 'alex@example.com', at: new Date().toISOString()};
  assert.deepEqual(await invoke('notifyJoin', '123456'), {ok: true});
  assert.equal(kept.accountLeft.back, true);
  await restart();
  assert.deepEqual(await invoke('storeConsentHeld'), {at: LATER, owed: false}, 'the newer copy is there');
  await restart();
  await invoke('storeConsentHeld');
  assert.equal(site.takeBacks.length, 1, 'told once');
  assert.ok(site.takeBacks[0] >= HOUR, 'with the time the person asked');
});

// Why (1 Jan 2027, Codex on #5583): the note was filed under the last Always on address, an account this computer had left, and coming back there deleted that account's copy.
test('scenario: on another account without a move, agreed there, taken off it, the copy taken back: back on the first account its copy stays', async t => {
  const {kept, site, restart, invoke} = world(t);
  Object.assign(kept, {storeConsent: {yes: null, owed: 0}});
  Object.assign(kept.hostedSearch, {on: false});   // Always on is off here and still names alex@
  Object.assign(site, {down: false, who: [200, {ok: true, email: 'bea@example.com'}]});   // a code moved this computer to bea@ with nothing here to move
  assert.equal((await invoke('storeConsentGive')).ok, true);
  Object.assign(site, {who: null, saysConsent: UNKNOWN});
  assert.equal((await invoke('storeConsentWithdraw')).left, true);
  assert.deepEqual([kept.accountLeft.email, kept.accountLeft.copy], ['bea@example.com', true]);
  Object.assign(site, {saysConsent: null, agreedAt: AT, takeBacks: []});
  kept.notifyJoin = {by: ['email'], email: 'alex@example.com', at: new Date().toISOString()};
  assert.deepEqual(await invoke('notifyJoin', '123456'), {ok: true});
  await restart();
  await invoke('storeConsentHeld');
  assert.deepEqual(site.takeBacks, [], 'nobody asked for alex@\'s copy to be deleted');
});

test('scenario: which account the copy was on is not known (our site gave no answer at the yes): the note deletes nothing later', async t => {
  const {kept, site, invoke} = world(t);
  delete kept.storeConsent.yes.account;   // a yes from an earlier version, no account with it
  Object.assign(site, {saysConsent: UNKNOWN, says: UNKNOWN, down: false});
  assert.equal((await invoke('storeConsentWithdraw')).left, true);
  assert.deepEqual([kept.accountLeft.email, kept.accountLeft.copy], ['alex@example.com', undefined]);
});

test('scenario: a computer our site has no account for, with no address known here: the card says so, not that it failed', async t => {
  const {kept, site, invoke} = world(t);
  delete kept.hostedSearch.email;
  delete kept.storeConsent.yes.account;
  Object.assign(site, {saysConsent: UNKNOWN, says: UNKNOWN, down: false});
  assert.equal((await invoke('storeConsentWithdraw')).left, true);
  assert.deepEqual([(await invoke('hostedOff')).left, kept.accountLeft], [true, undefined]);
});

// Server store (1 Jan 2027): 'applications' = a newer "Ready to send" yes stayed. Any word in `kept` means not everything was deleted.
test('scenario: a late delete after a newer "Ready to send" yes: not called deleted, nothing owed; a take-back that kept the copy says so', async t => {
  const {kept, site, restart, invoke} = world(t);
  await invoke('hostedOff');
  Object.assign(site, {down: false, says: [200, {ok: true, everything: false, kept: ['applications']}]});
  await restart();
  assert.deepEqual([kept.hostedSearch.deleteOwed, kept.hostedSearch.deletedAt || ''], [false, '']);
  site.saysConsent = [200, {ok: true, kept: ['copy']}];
  assert.deepEqual(await invoke('storeConsentWithdraw'), {ok: true, kept: true});
});

// Why (1 Jan 2027, Codex on #5583): "Try again" stamped the debt with now, so a copy agreed to since the first press went with it.
test('scenario: "Try again" an hour later: the take-back and the delete still count from the first press; asked anew with Always on visibly on, from now', async t => {
  const {kept, site, invoke} = world(t);
  assert.equal((await invoke('storeConsentWithdraw')).ok, false);
  kept.storeConsent.owed -= HOUR * 1000;
  await invoke('storeConsentWithdraw');
  assert.ok(site.ages.at(-1) >= HOUR, 'a yes from half an hour ago stays');
  await invoke('hostedOff');
  Object.assign(kept.hostedSearch, {on: false, deleteAskedAt: kept.hostedSearch.deleteAskedAt - HOUR * 1000});
  await invoke('hostedDelete');
  assert.ok(site.ages.at(-1) >= HOUR, 'pressed again with Always on off: the first press counts');
  kept.hostedSearch.on = true;
  await invoke('hostedDelete');
  assert.equal(site.ages.at(-1), 0, 'the question asked with Always on visibly on is a new one');
});

test('a note that takes a copy back is left as it is by a later delete of another account', () => {
  const was = {at: '2026-12-20T10:00:00.000Z', email: 'bea@example.com', removed: true, copy: true, asked: 5};
  const kept = {hostedSearch: {email: 'alex@example.com'}, accountLeft: was}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  leftThere(storage);
  assert.deepEqual(kept.accountLeft, was);
});
