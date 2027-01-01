// "Restore from Always on" (lib/restore.js): against a fake of the site that keeps one stored copy and counts every write, so a new computer that has not restored yet is seen to leave that copy alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {state, turnOn} from '../../../lib/hosted-search.js';
import {answerNotice, apply, drop, heldThere, notices, offered, start, summaryOf, take, verify} from '../../../lib/restore.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const EMAIL = 'alex@example.com', NOW = new Date('2026-12-30T10:00:00Z');
const COPY = {search: {target_roles: ['nurse', 'midwife'], locations: {top_tier: ['bern'], abroad: ['berlin', 'paris']}}, profile: '# Alex\nNurse', boards: [{url: 'https://harbour.example/jobs?q={role}', name: 'Harbour Jobs'}]};

function mac(settings = {}, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-restore-')), mine = {...settings};
  const at = (...parts) => path.join(dir, ...parts);
  const st = {dir, settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0002.tok' : ''), setSecret: strictSetSecret(), path: at,
    readText: name => { try { return fs.readFileSync(at(name), 'utf8'); } catch { return ''; } }, writeText: (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); }};
  for (const [name, text] of Object.entries(files)) st.writeText(name, text);
  return st;
}
/** The site: the stored copy, the account's schedule and inbox; `answers` replaces an answer by "METHOD route". */
function site(answers = {}) {
  const held = {config: structuredClone(COPY), schedule: {state: 'on', asked_hours: 6}}, writes = [], linked = {now: false};
  const fetcher = async (url, init = {}) => {
    const {pathname} = new URL(url), method = init.method || 'GET', key = `${method} ${pathname}`, body = init.body ? JSON.parse(init.body) : undefined;
    if (answers[key]) { const {status = 200, ...said} = answers[key]; return Response.json(said, {status}); }
    if (key === 'POST /api/hosted/restore/start') return Response.json({ok: true, minutes: 10});
    if (key === 'POST /api/hosted/restore/verify') { if (body.code !== '123456') return Response.json({ok: false, error: 'wrong', left: 4}, {status: 400}); linked.now = true; return Response.json({ok: true, minutes: 15}); }
    if (key === 'POST /api/hosted/restore/take') return Response.json({ok: true, found: true, copiedAt: '2026-12-28T15:40:00Z', config: held.config, jobs: 1});
    if (key === 'GET /api/hosted/schedule') return Response.json({ok: true, schedule: linked.now ? held.schedule : null});
    if (key === 'GET /api/hosted/inbox') return Response.json({ok: true, matches: [{id: 7, job: 'j1', title: 'Nurse'}]});
    if (key === 'GET /api/hosted/restore') return new Response('{}', {status: 401});
    writes.push(key);
    if (key === 'PUT /api/hosted/config') held.config = body;
    return Response.json({ok: true});
  };
  return {held, writes, linked, fetcher};
}
const store = (rows = []) => ({rows, call: async (_storage, table, verb, {employer} = {}) => { assert.equal(table, 'employers'); if (verb === 'list') return rows; rows.push(employer); return {}; }});
const engine = async () => ({code: 0, stdout: '1 new matches added'});
const code = (st, s, more = {}) => verify(st, {email: EMAIL, code: '123 456', ...more}, {fetcher: s.fetcher});

test('an empty computer leaves the stored copy untouched: through the code, a cancel, and turning Always on on before an answer', async () => {
  const st = mac(), s = site(), before = JSON.stringify(s.held), settings = JSON.stringify(st.settings());
  assert.deepEqual(await start(st, EMAIL, {fetcher: s.fetcher}), {ok: true});
  assert.equal((await code(st, s)).ok, true);
  drop();
  assert.equal(await heldThere(st, {fetcher: s.fetcher}), 'restore', 'the window asks: restore or replace');
  assert.deepEqual([s.writes, JSON.stringify(s.held)], [[], before]);
  assert.deepEqual([JSON.stringify(st.settings()), fs.readdirSync(st.dir)], [settings, []], 'and nothing is written here');
  assert.deepEqual(await apply(st, {...store(), runEngine: engine, fetcher: s.fetcher}), {ok: false, reason: 'expired'}, 'cancelled: nothing is kept to restore');
});

test('what was found is told in counts, never in the profile\'s own words', async () => {
  const st = mac(), s = site(), answer = await code(st, s);
  assert.deepEqual(answer, {ok: true, found: {copiedAt: '2026-12-28T15:40:00Z', profile: true, jobs: 1, boards: 1, titles: 2, places: 3}});
  assert.deepEqual(summaryOf({jobs: 3}), {copiedAt: null, profile: false, jobs: 3, boards: 0, titles: 0, places: 0});
  drop();
});

test('Restore: the profile, search, board and jobs are here, setup is done, automatic applying is off, and the copy there is the same', async () => {
  const st = mac({apply: {mode: 'auto', autoConfirmedAt: '2026-12-01T00:00:00Z'}, schedule: {apply: 2}}), s = site(), own = store();
  await code(st, s);
  assert.deepEqual(await apply(st, {...own, runEngine: engine, fetcher: s.fetcher, now: NOW}), {ok: true, jobs: 1, kept: false});
  assert.equal(st.readText('profile.md'), COPY.profile);
  assert.deepEqual(JSON.parse(st.readText('config/search.json')), COPY.search);
  assert.deepEqual(own.rows.map(({name, kind, origin, active, feed}) => ({name, kind, origin, active, feed})), [{name: 'Harbour Jobs', kind: 'Job board', origin: 'Your list', active: true, feed: COPY.boards[0].url}]);
  const settings = st.settings();
  assert.deepEqual([settings.setupDone, settings.apply.mode, settings.schedule, settings.afterImport], [true, 'fill', {apply: 0, search: 6}, {mode: true, times: true, servers: true}]);
  assert.deepEqual([state(st).on, state(st).email, state(st).after], [true, EMAIL, 7]);
  assert.deepEqual([s.writes, s.held.config], [['PUT /api/hosted/schedule'], COPY], 'only the schedule: this computer is the one that searches');
  assert.equal(await heldThere(st, {fetcher: s.fetcher}), false);
});

test('a profile already on this computer goes to its backup folder; a board already here is not added twice', async () => {
  const st = mac({}, {'profile.md': 'Mine'}), s = site(), own = store([{name: 'harbour jobs', feed: COPY.boards[0].url}]);
  await code(st, s);
  await apply(st, {...own, runEngine: engine, fetcher: s.fetcher});
  const [folder] = fs.readdirSync(st.path('backup'));
  assert.equal(st.readText(`backup/${folder}/profile.md`), 'Mine');
  assert.equal(own.rows.length, 1);
});

test('Notion wins: its profile and search settings stay, only the found jobs come', async () => {
  const st = mac({notionIds: {NOTION_PROFILE_PAGE_ID: 'p'}}, {'config/search.json': '{"mine":1}\n'}), s = site(), own = store(), key = st.secret;
  st.secret = name => (name === 'NOTION_TOKEN' ? 'tok' : key(name));
  await code(st, s);
  assert.deepEqual(await apply(st, {...own, runEngine: engine, fetcher: s.fetcher}), {ok: true, jobs: 1, kept: true});
  assert.deepEqual([st.readText('profile.md'), st.readText('config/search.json'), own.rows.length], ['', '{"mine":1}\n', 0]);
});

test('no answer when Restore is pressed: nothing is written, and it can be pressed again', async () => {
  const st = mac(), s = site();
  await code(st, s);
  assert.deepEqual(await apply(st, {...store(), runEngine: engine, fetcher: async () => { throw new Error('offline'); }}), {ok: false, reason: 'offline'});
  assert.deepEqual([st.settings(), fs.readdirSync(st.dir)], [{}, []]);
  assert.equal((await apply(st, {...store(), runEngine: engine, fetcher: s.fetcher})).ok, true);
});

test('a write that fails halfway: setup is not called done and Always on stays off, so nothing is pushed', async () => {
  const st = mac(), s = site();
  await code(st, s);
  await assert.rejects(apply(st, {call: async () => { throw new Error('The store did not answer'); }, runEngine: engine, fetcher: s.fetcher}));
  assert.deepEqual([st.settings().setupDone, state(st).on, s.writes], [undefined, false, []]);
  assert.equal((await apply(st, {...store(), runEngine: engine, fetcher: s.fetcher})).ok, true, 'and Restore can be pressed again');
});

test('every refusal has its reason, and a full account asks which computer to take off', async () => {
  const st = mac(), route = 'POST /api/hosted/restore/verify', installs = [{id: 'a', computer: 'Mac mini'}];
  assert.deepEqual(await verify(st, {email: EMAIL, code: '12'}), {ok: false, reason: 'digits'});
  assert.deepEqual(await verify(st, {email: EMAIL, code: '000000'}, {fetcher: site().fetcher}), {ok: false, reason: 'wrong', left: 4});
  assert.deepEqual(await verify(st, {email: EMAIL, code: '123456'}, {fetcher: async () => { throw new Error('offline'); }}), {ok: false, reason: 'offline'});
  assert.deepEqual(await code(st, site({[route]: {status: 429, ok: false, error: 'locked'}})), {ok: false, reason: 'locked'});
  assert.deepEqual(await code(st, site({[route]: {status: 409, ok: false, error: 'choose', full: true, installs}})), {ok: false, choose: {full: true, installs}});
  assert.deepEqual(await code(st, site({'POST /api/hosted/restore/take': {status: 503, ok: false, error: 'later'}})), {ok: false, reason: 'later'});
  assert.deepEqual(await take(st, EMAIL, {fetcher: site({'POST /api/hosted/restore/take': {ok: true, found: false}}).fetcher}), {ok: true, found: null});
  assert.deepEqual(await start(st, EMAIL, {fetcher: site({'POST /api/hosted/restore/start': {ok: false, error: 'wait'}, }).fetcher}).then(answer => answer.reason || answer.ok), 'wait');
});

test('offered only when the site has the route, asked without this computer\'s key', async () => {
  const asked = [], answer = status => async (url, init = {}) => { asked.push(init.headers); return new Response('', {status}); };
  assert.deepEqual([await offered({fetcher: answer(401)}), await offered({fetcher: answer(404)}), await offered({fetcher: async () => { throw new Error('offline'); }})], [true, false, false]);
  assert.deepEqual(asked, [undefined, undefined]);
});

test('a computer that had Always on itself is not asked; the first one on a new address neither', async () => {
  const s = site();
  assert.equal(await heldThere(mac(), {fetcher: s.fetcher}), false, 'no account yet');
  s.linked.now = true;
  assert.equal(await heldThere(mac({hostedSearch: {on: false, copiedAt: '2026-12-01T00:00:00Z'}}), {fetcher: s.fetcher}), false);
  s.held.schedule.state = 'off';
  assert.equal(await heldThere(mac(), {fetcher: s.fetcher}), false);
  const st = mac({}, {'profile.md': 'New person', 'config/search.json': '{}'});
  assert.equal((await turnOn(st, {email: EMAIL}, {fetcher: s.fetcher})).ok, true);
});

test('not known, or not open yet: no answer is never "nothing there", and a restore that is switched off still asks before a copy is replaced', async () => {
  const s = site(), st = mac();
  s.linked.now = true;
  assert.equal(await heldThere(st, {fetcher: async () => { throw new Error('offline'); }}), null);
  assert.equal(await heldThere(st, {fetcher: site({'GET /api/hosted/schedule': {status: 503}}).fetcher}), null);
  assert.equal(await heldThere(st, {fetcher: site({'GET /api/hosted/schedule': {status: 401}}).fetcher}), false);
  const off = site({'GET /api/hosted/restore': {status: 404}});
  off.linked.now = true;
  assert.equal(await heldThere(st, {fetcher: off.fetcher}), 'replace');
  off.held.schedule.state = 'off';
  assert.equal(await heldThere(st, {fetcher: off.fetcher}), false, 'nothing runs there');
  assert.equal(await heldThere(st, {fetcher: s.fetcher}), 'restore');
});

test('a restore on another computer is told until it is answered; a removal that failed keeps it', async () => {
  const st = mac({hostedSearch: {on: true}}), one = {id: 'r1', computer: 'MacBook Air', at: '2026-12-29T10:00:00Z'}, gets = {'GET /api/hosted/restore': {ok: true, restores: [one]}}, s = site(gets);
  assert.deepEqual(await notices(st, {fetcher: s.fetcher}), [one]);
  assert.equal((await answerNotice(st, 'r1', true, {fetcher: site({'DELETE /api/hosted/restore': {status: 503, ok: false}}).fetcher})).ok, false);
  assert.equal((await notices(st, {fetcher: s.fetcher})).length, 1);
  assert.equal((await answerNotice(st, 'r1', true, {fetcher: s.fetcher})).ok, true);
  assert.deepEqual(s.writes, ['DELETE /api/hosted/restore']);
  assert.deepEqual(await notices(st, {fetcher: s.fetcher}), []);
  assert.deepEqual(await notices(mac(), {fetcher: s.fetcher}), [], 'Always on is off here: nothing is asked');
});
