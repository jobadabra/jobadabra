// The job boards the person adds (lib/job-boards-handlers.js): what is saved, what is refused, what the site is told (a name and a fixed word, never the pasted address), and the answer said once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ASKED_FILE, MAX_BOARDS, isOwn, jobBoards, ownBoards, withReads} from '../../../lib/job-boards-handlers.js';
import {setSiteOff} from '../../../lib/recipes.js';

const URL_ = 'https://harbour.example/search?q=night+nurse&where=leeds';
const ROW = {name: 'Harbour Jobs', kind: 'Job board', origin: 'Your list', active: true, careers_url: URL_, feed: URL_, website: 'https://harbour.example/'};
const FOUND = {ok: true, kind: 'board', partly: false, searched: false, name: 'Harbour Jobs', host: 'harbour.example', jobs: 28, fit: 6, row: ROW};

function world({answer = FOUND, rows = [], site = () => ({ok: true}), files = {}} = {}) {
  const settings = {}, runs = [], sent = [], lines = [];
  const storage = {settings: () => settings, saveSettings: more => Object.assign(settings, more), readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }, path: name => name};
  const call = async (_s, _entity, method, kwargs) => {
    if (method === 'list') return rows.map(row => ({...row}));
    if (method === 'remove') { rows.splice(rows.findIndex(row => row.name === kwargs.name), 1); return null; }
    const same = rows.find(row => row.name === kwargs.employer.name);
    if (same) Object.assign(same, kwargs.employer); else rows.push({id: `e${rows.length + 1}`, ...kwargs.employer});
    return kwargs.employer;
  };
  const run = async (_s, args, _line, _env, options) => { runs.push({args, options}); return {code: answer ? 0 : 1, stdout: answer ? `${JSON.stringify(typeof answer === 'function' ? answer(args[2]) : answer)}\n` : ''}; };
  const fetcher = async (url, {method, body, headers}) => { sent.push({url, method, body: body ? JSON.parse(body) : null, headers}); const said = site(method, body ? JSON.parse(body) : null); return {ok: !!said, status: said ? 200 : 500, json: async () => said}; };
  const boards = jobBoards(storage, {log: (...line) => lines.push(line), run, call, fetcher, base: 'https://site.example', token: async () => 'token', now: () => Date.parse('2026-12-15T08:00:00Z')});
  return {boards, rows, runs, sent, lines, files, settings};
}

test('a board is saved exactly as the check gave it, and the page is read once', async () => {
  const {boards, rows, runs, lines} = world();
  assert.equal((await boards.check(URL_)).jobs, 28);
  const added = await boards.add(URL_);
  assert.deepEqual([added.ok, added.name, 'row' in added], [true, 'Harbour Jobs', false]);
  assert.equal(runs.length, 1);
  assert.deepEqual([rows[0].feed, rows[0].added, isOwn(rows[0])], [URL_, '2026-12-15', true]);
  assert.deepEqual(runs[0].options, {logArgs: ['src.desktop', 'board-check'], privateOutput: true});
  assert.ok(!JSON.stringify(lines).includes('night+nurse'), 'the pasted address is in no log line');
});

test('a second search on the same board is its own row and never writes over the first', async () => {
  const other = URL_.replace('leeds', 'york');
  const {boards, rows} = world({answer: url => ({...FOUND, row: {...ROW, careers_url: url, feed: url}})});
  await boards.add(URL_); await boards.add(other);
  assert.deepEqual(rows.map(row => [row.name, row.feed]), [['Harbour Jobs', URL_], ['Harbour Jobs 2', other]]);
  assert.equal((await boards.check(URL_)).reason, 'already');
});

test('the same board typed another way is already added (the engine saves its own address)', async () => {
  const {boards, rows} = world();
  await boards.add('harbour.example/search?q=night+nurse&where=leeds');
  assert.equal((await boards.check('HTTPS://Harbour.example/search?q=night+nurse&where=leeds')).reason, 'already');
  assert.equal((await boards.add('harbour.example/search?q=night+nurse&where=leeds')).reason, 'already');
  assert.deepEqual(rows.map(row => row.name), ['Harbour Jobs'], 'never a second row for one board');
});

test('Always on gets only the boards the person added, at the address each search reads', async () => {
  const rows = [{...ROW, feed: 'https://harbour.example/jobs/{role}'}, {...ROW, name: 'Found', origin: 'Find employers'}, {name: 'A clinic', kind: 'Employer', origin: 'Your list'}];
  assert.deepEqual(await ownBoards({}, async () => rows), [{url: 'https://harbour.example/jobs/{role}', name: 'Harbour Jobs'}]);
});

test('at most 10, counting only the boards the person added', async () => {
  const rows = [{id: 'x', name: 'Found', kind: 'Job board', origin: 'Find employers', active: true}, ...Array.from({length: MAX_BOARDS}, (_, n) => ({...ROW, id: `b${n}`, name: `B${n}`, careers_url: `https://b${n}.example/`}))];
  const {boards, runs} = world({rows});
  assert.equal((await boards.check(URL_)).reason, 'full');
  assert.equal(runs.length, 0, 'the page is not read for nothing');
});

test("a company's page: a known employer keeps its own feed and is only turned on", async () => {
  const answer = {...FOUND, kind: 'employer', name: 'Northwind', row: {name: 'Northwind', kind: 'Employer', origin: 'Your list', active: true, ats: 'lever', slug: 'northwind'}};
  const {boards, rows} = world({answer, rows: [{id: 'n', name: 'Northwind', kind: 'Employer', origin: 'Find employers', active: false, ats: 'ashby', slug: 'nw'}]});
  await boards.add('https://jobs.lever.co/northwind');
  assert.deepEqual([rows.length, rows[0].active, rows[0].ats, rows[0].slug, rows[0].origin], [1, true, 'ashby', 'nw', 'Find employers']);
});

test('only a board the person added can be removed', async () => {
  const {boards, rows} = world({rows: [{...ROW, id: 'mine'}, {id: 'e', name: 'Northwind', kind: 'Employer', origin: 'Your list'}]});
  assert.equal((await boards.remove('e')).ok, false);
  assert.equal((await boards.remove('mine')).ok, true);
  assert.deepEqual(rows.map(row => row.id), ['e']);
});

test('the engine stopped: no verdict on the board', async () => assert.deepEqual(await world({answer: null}).boards.check(URL_), {ok: false, reason: 'later'}));

test('an ask sends the site name and a fixed word, never the address; a login or a wrong address is not asked for', async t => {
  setSiteOff(''); t.after(() => setSiteOff(''));
  const {boards, sent, files} = world({files: {'config/search.json': '{"google_jobs":{"country":"gb"}}'}});
  assert.equal((await boards.ask(`www.${URL_.slice(8)}`, 'refuses')).ok, true);
  assert.deepEqual(sent.map(one => [one.url, one.method, one.body]), [['https://site.example/api/board-asks', 'POST', {host: 'harbour.example', why: 'refuses', country: 'gb'}]]);
  assert.ok(files[ASKED_FILE].includes('night+nurse'), 'the address stays on this computer, for the day it is supported');
  for (const reason of ['login', 'gone', 'address', 'later']) assert.equal((await boards.ask(URL_, reason)).ok, false, reason);
  assert.equal(sent.length, 1);
});

test('an ask the site did not take is not kept as asked', async t => {
  setSiteOff(''); t.after(() => setSiteOff(''));
  const {boards, files} = world({site: () => null});
  assert.equal((await boards.ask(URL_, 'refuses')).ok, false);
  assert.equal(files[ASKED_FILE], undefined);
});

test('supported: added at the kept address, said once; declined: said once; not answered yet: kept', async t => {
  setSiteOff(''); t.after(() => setSiteOff(''));
  const asked = ['harbour.example', 'closed.example', 'quiet.example'].map(host => ({host, url: host === 'harbour.example' ? URL_ : `https://${host}/`}));
  const w = world({files: {[ASKED_FILE]: JSON.stringify(asked)}, site: method => (method === 'GET' ? {ok: true, supported: ['harbour.example'], declined: ['closed.example']} : {ok: true})});
  assert.deepEqual(await w.boards.news(), [{host: 'harbour.example', name: 'Harbour Jobs', state: 'added'}, {host: 'closed.example', name: 'closed.example', state: 'declined'}]);
  assert.equal(w.rows[0].feed, URL_);
  assert.deepEqual(JSON.parse(w.files[ASKED_FILE]).map(one => one.host), ['quiet.example']);
  assert.deepEqual(w.sent.at(-1).body, {told: ['harbour.example', 'closed.example']});
  assert.deepEqual(await w.boards.news(), [], 'not asked again the same morning');
});

test('the last read is on its own board only, with the jobs that fit, never the number read', () => {
  const storage = {readText: () => JSON.stringify({[URL_]: {state: 'ok', jobs: 99, relevant: 6, at: 'x'}})};
  const [mine, other] = withReads(storage, [ROW, {...ROW, origin: 'Find employers'}]);
  assert.deepEqual(mine.last, {state: 'ok', fit: 6, at: 'x'});
  assert.equal(other.last, undefined);
  const refused = withReads({readText: () => JSON.stringify({[URL_]: {state: 'browser'}})}, [{...ROW, feed_status: 'Feed found'}])[0];
  assert.equal(refused.feed_status, 'Manual watch', 'a board that refuses now is not shown as found');
});
