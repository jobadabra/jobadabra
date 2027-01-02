// Moving home from Notion to this computer (lib/home-move.js): the switch only after a whole comparison, the pause around it, and a stopped move that changes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {cannotMove, FOLDER, moveToThisComputer} from '../../../lib/home-move.js';
import * as pause from '../../../lib/moving-pause.js';
import {call as askNotion} from '../../../lib/notion-core.js';
import {createStorage} from '../../../lib/storage.js';

const onNotion = (settings = {}) => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-home-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'notion', notionIds: {NOTION_PROFILE_PAGE_ID: 'profile-page'}, ...settings});
  storage.setSecret('NOTION_TOKEN', 'ntn_test');
  return storage;
};
const write = (storage, name, text) => { fs.mkdirSync(path.dirname(storage.path(name)), {recursive: true}); fs.writeFileSync(storage.path(name), text); };
const read = (storage, name) => fs.readFileSync(storage.path(name), 'utf8');
const DONE = {ok: true, counts: {applications: 2}, joined: [{title: 'SRE', company: 'Acme', rows: 2}], left: [{where: 'profile', what: 'page: Mine'}]};
/** An engine that fills the folder and answers each pass in turn. */
const engine = (storage, ...answers) => {
  const asked = [];
  return {asked, run: async (_storage, args, _onLine, _env, options) => {
    asked.push({args, options, paused: pause.moving(), store: storage.settings().store});
    const answer = answers[asked.length - 1] ?? answers.at(-1);
    if (answer instanceof Error) throw answer;
    write(storage, path.join(FOLDER, 'tracker.sqlite'), 'moved');
    write(storage, path.join(FOLDER, 'files', 'a1', 'cv.pdf'), 'pdf');
    write(storage, path.join(FOLDER, 'texts', 'profile.md'), '# Moved');
    options.onText('moving applications 1/2\nmoving appl'); options.onText('ications 2/2\nreading matches 100/0\nagain reading texts 1/3\nagain 2 sending texts 1/2\nworking\nresult matches 5431 2\nread nothing 1/2\n');
    return typeof answer === 'object' ? {code: answer.ok ? 0 : 3, stdout: `moving applications 2/2\n${JSON.stringify(answer)}\n`} : {code: 1, stdout: answer};
  }};
};

test('copied while the app works, compared again in the pause, then switched: what lay here before is in the backup folder', async () => {
  const storage = onNotion(), {asked, run} = engine(storage, DONE), steps = [], stages = [], logged = [];
  write(storage, 'data/tracker.sqlite', 'old'); write(storage, 'profile.md', '# Old'); write(storage, 'portrait.md', '# Portrait');
  const done = await moveToThisComputer(storage, {run, onProgress: step => steps.push(step), onStage: stage => stages.push([stage, pause.moving()]), log: (...line) => logged.push(line), now: new Date('2027-01-02T10:00:00Z')});
  assert.deepEqual(asked.map(a => [a.paused, a.store]), [[false, 'notion'], [true, 'notion']]);
  assert.deepEqual(stages, [['copying', false], ['checking', true]]);
  assert.deepEqual(steps.slice(0, 7), [{entity: 'applications', done: 1, total: 2}, {entity: 'applications', done: 2, total: 2}, {entity: 'matches', done: 100, total: 0, reading: true}, {entity: 'texts', done: 1, total: 3, reading: true, again: true}, {entity: 'texts', done: 1, total: 2, sending: true, again: true}, {alive: true}, {entity: 'matches', checked: 5431, changed: 2}]);
  assert.deepEqual([done.ok, done.joined, done.left], [true, DONE.joined, DONE.left]);
  assert.equal(storage.settings().store, 'sqlite');
  assert.deepEqual([read(storage, 'data/tracker.sqlite'), read(storage, 'data/files/a1/cv.pdf'), read(storage, 'profile.md'), read(storage, 'portrait.md')], ['moved', 'pdf', '# Moved', '# Portrait']);
  assert.deepEqual([fs.readFileSync(path.join(done.backup, 'data/tracker.sqlite'), 'utf8'), fs.readFileSync(path.join(done.backup, 'profile.md'), 'utf8')], ['old', '# Old']);
  assert.ok(!fs.existsSync(storage.path(FOLDER)));
  assert.equal(pause.moving(), false);
  assert.ok(asked.every(a => a.options.privateOutput), 'what it names is the person\'s data');
  assert.ok(!JSON.stringify(logged).includes('Acme') && !JSON.stringify(logged).includes('Mine'));
});

test('no internet, the engine gone, a difference that stays: Notion stays the home, nothing here changes, and the pause is over', async () => {
  for (const [answers, reason] of [[[new Error('spawn')], 'stopped'], [['Traceback: URLError'], 'stopped'], [[DONE, 'Traceback: URLError'], 'stopped'], [[DONE, new Error('closed')], 'stopped'],
    [[DONE, {ok: false, why: 'differs', differs: {events: 1}}], 'differs'], [[{ok: false, why: 'not empty'}], 'not empty']]) {
    const storage = onNotion(), {run} = engine(storage, ...answers);
    write(storage, 'data/tracker.sqlite', 'old');
    assert.deepEqual(await moveToThisComputer(storage, {run, log: () => {}}), {ok: false, reason});
    assert.deepEqual([storage.settings().store, read(storage, 'data/tracker.sqlite'), pause.moving()], ['notion', 'old', false]);
  }
});

test('something that kept changing during the first copy is compared again in the pause', async () => {
  const storage = onNotion(), {asked, run} = engine(storage, {ok: false, why: 'differs'}, DONE);
  assert.equal((await moveToThisComputer(storage, {run, log: () => {}})).ok, true);
  assert.equal(asked.length, 2);
});

test('runs already going end first, and a second press waits for the same move', async () => {
  const storage = onNotion(), {asked, run} = engine(storage, DONE);
  let free; const waited = []; const busy = new Promise(done => { free = done; });
  const first = moveToThisComputer(storage, {run, settled: async () => { waited.push(pause.moving()); await busy; }, log: () => {}}), second = moveToThisComputer(storage, {run});
  await new Promise(done => setImmediate(done));
  assert.deepEqual([asked.length, waited, pause.moving()], [1, [false], false], 'no pause while a search still runs');
  free();
  assert.equal(await first, await second);
  assert.deepEqual([asked.length, waited], [2, [false, true]]);
});

test('while it moves a change straight to Notion is refused and a read is not', async () => {
  const end = pause.begin(), asked = [], fetcher = async (url, {method}) => { asked.push(method); return {ok: true, json: async () => ({})}; };
  try {
    await assert.rejects(askNotion('t', 'PATCH', 'pages/a', {}, fetcher), error => error.moving === true);
    await askNotion('t', 'GET', 'pages/a', null, fetcher);
    await askNotion('t', 'POST', 'databases/a/query', {}, fetcher);
  } finally { end(); }
  await askNotion('t', 'PATCH', 'pages/a', {}, fetcher);
  assert.deepEqual(asked, ['GET', 'POST', 'PATCH']);
});

test('who keeps today\'s way: their own GitHub, the Telegram helper; and who is not on Notion', () => {
  assert.equal(cannotMove(onNotion()), '');
  assert.equal(cannotMove(onNotion({cloud: {repo: 'me/search'}})), 'cloud');
  assert.equal(cannotMove(onNotion({telegramCloud: {url: 'x'}})), 'cloud');
  assert.equal(cannotMove(onNotion({store: 'sqlite'})), 'not there');
});
