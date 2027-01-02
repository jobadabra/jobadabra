// Guard: data. Our servers → this computer (lib/server-move-back.js): the account stays the home until everything is here, and a stop gives it back. Made-up data, a made-up engine and account.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {FOLDER} from '../../../lib/home-move.js';
import * as pause from '../../../lib/moving-pause.js';
import {moveBackToThisComputer} from '../../../lib/server-move-back.js';
import {finishMove, standing} from '../../../lib/server-move.js';
import {createStorage} from '../../../lib/storage.js';
import {STATE_FILE} from '../../../lib/store-push.js';

const DONE = {ok: true, counts: {applications: 2}, held: {applications: 2}, joined: [], left: []}, OK = {ok: true}, GONE = {ok: false, status: 0};
function home(settings = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-back-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'server', serverMove: {id: 'there', to: 'server', state: 'done'}, ...settings});
  fs.mkdirSync(storage.path('data'), {recursive: true}); fs.writeFileSync(storage.path('data/tracker.sqlite'), 'from before');
  return storage;
}
function world(storage, {passes = [DONE], answers = {}} = {}) {
  const asked = [], calls = [];
  return {asked, calls, options: {log: () => {}, wait: async () => {}, level: async () => ({failed: []}),
    run: async (_storage, args, _line, env) => {
      asked.push({args: args.slice(1, 5), move: env.JOBADABRA_MOVE, paused: pause.moving()});
      const answer = passes[asked.length - 1] ?? passes.at(-1);
      if (answer instanceof Error) throw answer;
      fs.mkdirSync(storage.path(FOLDER), {recursive: true}); fs.writeFileSync(path.join(storage.path(FOLDER), 'tracker.sqlite'), 'from the account');
      return {code: answer.ok ? 0 : 3, stdout: JSON.stringify(answer)};
    },
    call: async (_storage, act, body) => { calls.push([act, body.to || '', body.moveId, pause.moving()]); const said = answers[act] || [OK]; return said.length > 1 ? said.shift() : said[0]; }}};
}
const held = storage => fs.readFileSync(storage.path('data/tracker.sqlite'), 'utf8');

test('copied while the person works; the account is closed only for the comparison; then this computer is the home', async () => {
  const storage = home(), {asked, calls, options} = world(storage), done = await moveBackToThisComputer(storage, options), id = calls[0][2];
  assert.deepEqual([done.ok, storage.settings().store, standing(storage).state, held(storage), pause.moving()], [true, 'sqlite', 'done', 'from the account', false]);
  assert.deepEqual(asked, [{args: ['--from', 'server', '--to', 'sqlite'], move: undefined, paused: false}, {args: ['--from', 'server', '--to', 'sqlite'], move: id, paused: true}]);
  assert.deepEqual(calls, [['begin', 'mac', id, true], ['commit', '', id, true]]);
  assert.equal(fs.readFileSync(path.join(done.backup, 'data/tracker.sqlite'), 'utf8'), 'from before');
});

test('the way back before anything was sent from there forgets the old copy\'s id: the next round does not wait six hours as for a stranger\'s', async () => {
  const storage = home({storeId: 'the-copy-from-before-the-move', storeCopiedAt: 'before'}), {options} = world(storage);
  assert.equal((await moveBackToThisComputer(storage, options)).ok, true);
  assert.deepEqual([storage.settings().storeId, storage.settings().storeCopiedAt, JSON.parse(storage.readText(STATE_FILE))], ['', null, {moved_home: true}]);
});

test('stopped at any point before the end: still on our servers, this computer\'s files untouched, and the account takes changes again', async () => {
  for (const [how, reason, dropped] of [[{passes: [new Error('offline')]}, 'stopped', false], [{answers: {begin: [GONE]}}, 'stopped', true], [{passes: [DONE, new Error('closed')]}, 'stopped', true], [{passes: [DONE, {ok: false, why: 'differs'}]}, 'differs', true]]) {
    const storage = home(), {calls, options} = world(storage, how);
    assert.deepEqual(await moveBackToThisComputer(storage, options), {ok: false, reason});
    assert.deepEqual([storage.settings().store, held(storage), pause.moving(), calls.some(each => each[0] === 'drop')], ['server', 'from before', false, dropped], reason);
  }
});

test('stopped with no connection, the account is opened again later', async () => {
  const storage = home(), {options} = world(storage, {passes: [DONE, new Error('offline')], answers: {drop: [GONE]}});
  await moveBackToThisComputer(storage, options);
  assert.equal(standing(storage).state, 'drop');
  const later = world(storage);
  assert.deepEqual([await finishMove(storage, {call: later.options.call}), later.calls[0][0], standing(storage)], ['done', 'drop', {id: 'there', to: 'server', state: 'done'}]);   // the move there is back: what it held still holds
});

test('files that did not come down stop it, and so does a move there that is not over', async () => {
  const storage = home(), {asked, options} = world(storage);
  assert.equal((await moveBackToThisComputer(storage, {...options, level: async () => ({failed: [{name: 'cv.pdf'}]})})).reason, 'files');
  storage.saveSettings({serverMove: {id: 'there', to: 'server', state: 'commit', counts: {}}});
  const busy = world(storage, {answers: {commit: [GONE]}});
  assert.equal((await moveBackToThisComputer(storage, busy.options)).reason, 'stopped');
  assert.equal(asked.length + busy.asked.length, 0);
});

test('the way back as the window calls it: its own first step gets the app\'s storage and brings the account\'s files', async () => {
  const storage = home(), {options} = world(storage), seen = [];
  const {level: _level, ...asShipped} = options;
  const said = {'sync.refresh': true, 'sync.state': {pending: 0, refused: []}, 'files.list': [], 'files.held': [], 'rows.all': {}, 'sync.forgotten': [], 'sync.store': 'made-up', 'settings.get': null};
  const run = async (given, args, line, env) => {
    if (args[1] !== 'call') return options.run(given, args, line, env);
    const asked = `${args[2]}.${args[3]}`;
    seen.push(asked);
    return {code: 0, stdout: JSON.stringify({result: asked in said ? said[asked] : []})};
  };
  const done = await moveBackToThisComputer(storage, {...asShipped, run});
  assert.deepEqual([done.ok, done.reason, seen.includes('files.list')], [true, undefined, true], seen.join(' '));
});

// Why (2 Jan 2027, a full-size rehearsal): one "too many" stopped the way back, which reads thousands of rows before it has a move id.
test('the site\'s "later" is waited out: every reading run is marked to wait, and a begin answered 429 is asked again, a few times and no more', async () => {
  const LATER = {ok: false, status: 429}, marks = [];
  const storage = home(), {calls, options} = world(storage, {answers: {begin: [LATER, LATER, OK]}});
  assert.equal((await moveBackToThisComputer(storage, {...options, run: async (given, args, line, env) => { marks.push(env.JOBADABRA_PATIENT); return options.run(given, args, line, env); }})).ok, true);
  assert.deepEqual([marks, calls.filter(each => each[0] === 'begin').length], [['1', '1'], 3]);
  const never = home(), longer = world(never, {answers: {begin: [LATER]}});
  assert.deepEqual(await moveBackToThisComputer(never, longer.options), {ok: false, reason: 'busy'});
  assert.deepEqual([longer.calls.filter(each => each[0] === 'begin').length, never.settings().store], [4, 'server']);
});
