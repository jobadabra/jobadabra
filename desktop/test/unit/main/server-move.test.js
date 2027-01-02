// Guard: data. Notion → our servers (lib/server-move.js): Notion stays the home until the account took the move, and a move cut off anywhere goes on. Made-up data, a made-up engine and account.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {AHEAD, FOLDER} from '../../../lib/home-move.js';
import {WHOLE_WORDS} from '../../../lib/store-consent.js';
import {registerMoveData} from '../../../lib/move-data-handlers.js';
import * as pause from '../../../lib/moving-pause.js';
import {finishMove, moveToOurServers, noticeOf, offered, standing} from '../../../lib/server-move.js';
import {createStorage} from '../../../lib/storage.js';
import {moveCall} from '../../../lib/store/move-calls.js';
import {changedHere} from '../../../lib/store/carry.js';
import {cacheFolder} from '../../../lib/store/server.js';

const HELD = {applications: 2, files: 1}, DONE = {ok: true, counts: {applications: 2}, held: HELD, joined: [], left: []};
const OK = {ok: true}, GONE = {ok: false, status: 0}, quiet = {log: () => {}, wait: async () => {}, boardsOf: async () => undefined};
function home() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-server-move-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'notion', notionIds: {NOTION_PROFILE_PAGE_ID: 'profile-page'}, storeConsent: {yes: {version: WHOLE_WORDS}}, minFit: 60, license: 'made-up-secret'});
  for (const [name, value] of [['NOTION_TOKEN', 'ntn_test'], ['JOBADABRA_DEVICE_TOKEN', 'DT1.a.b'], ['JOBADABRA_DEVICE_ACCOUNT', 'acc_one']]) storage.setSecret(name, value);
  fs.writeFileSync(storage.path('cv.pdf'), 'made up');
  return storage;
}
/** An engine that answers each pass in turn and fills the account's cache; an account that answers each call in turn. */
function world(storage, {passes = [DONE], answers = {}} = {}) {
  const asked = [], calls = [];
  const run = async (_storage, args, _line, env, options) => {
    asked.push({args, env, options, paused: pause.moving(), own: JSON.parse(fs.readFileSync(args[args.indexOf('--own') + 1], 'utf8'))});
    const answer = passes[asked.length - 1] ?? passes.at(-1), cache = path.join(storage.path(FOLDER), path.relative(storage.path('data'), cacheFolder(storage, 'acc_one')));
    if (answer instanceof Error) throw answer;
    fs.mkdirSync(cache, {recursive: true}); fs.writeFileSync(path.join(cache, 'tracker.sqlite'), 'the cache');
    return {code: answer.ok ? 0 : 3, stdout: JSON.stringify(answer)};
  };
  const call = async (_storage, act, body) => {
    calls.push({act, body, paused: pause.moving(), store: storage.settings().store});
    const said = answers[act] || [OK];
    return said.length > 1 ? said.shift() : said[0];
  };
  return {asked, calls, run, call, options: {...quiet, run, call}};
}
const cached = storage => fs.existsSync(path.join(cacheFolder(storage, 'acc_one'), 'tracker.sqlite'));

test('copied, compared in the pause, switched, committed: and no secret or Mac-only setting goes', async () => {
  const storage = home(), {asked, calls, options} = world(storage), stages = [];
  const done = await moveToOurServers(storage, {...options, onStage: stage => stages.push([stage, pause.moving()])});
  assert.deepEqual([done.ok, storage.settings().store, standing(storage).state, cached(storage), pause.moving()], [true, 'server', 'done', true, false]);
  assert.deepEqual(stages, [['copying', false], ['checking', true]]);
  assert.deepEqual(calls.map(each => [each.act, each.paused]), [['begin', false], ['commit', true]]);
  assert.deepEqual(calls[1].body, {moveId: calls[0].body.moveId, counts: HELD});
  const [{args, env, options: how, own}] = asked;
  assert.deepEqual([args.slice(0, 5), env.JOBADABRA_DEVICE_TOKEN, env.JOBADABRA_MOVE, how.ofTheMove, how.privateOutput], [['src.stores.move', '--from', 'notion', '--to', 'server'], 'DT1.a.b', calls[0].body.moveId, true, true]);
  assert.ok(!args.join(' ').includes('DT1'), 'no token where the log sees it');
  assert.deepEqual([own.files, own.settings.preferences.minFit], [['cv.pdf'], 60]);
  assert.ok(!JSON.stringify(own).includes('made-up-secret'));
  assert.ok(!fs.existsSync(storage.path(FOLDER)));
});

// Why (2 Jan 2027, the owner's move): the app rewrites some of its own files while it is paused; each was compared with what had been sent a moment before, and never came out equal.
test('in the pause the engine is given each own file as it stood then, whatever the app writes meanwhile; a later change is still the computer\'s to carry', async () => {
  const storage = home(), seen = [];
  fs.mkdirSync(storage.path('apply-runs'));
  fs.writeFileSync(storage.path('apply-runs/a.json'), 'then');
  const {options, run} = world(storage);
  const rewriting = async (...given) => {
    const result = await run(...given), args = given[1], own = JSON.parse(fs.readFileSync(args[args.indexOf('--own') + 1], 'utf8'));
    if (!pause.moving()) seen.push(own.still ?? 'live');
    else {
      fs.writeFileSync(storage.path('apply-runs/a.json'), 'written in the pause');
      seen.push(fs.readFileSync(path.join(own.still, 'apply-runs/a.json'), 'utf8'), fs.readFileSync(path.join(own.still, 'cv.pdf'), 'utf8'));
    }
    return result;
  };
  assert.equal((await moveToOurServers(storage, {...options, run: rewriting})).ok, true);
  assert.deepEqual(seen, ['live', 'then', 'made up']);
  assert.equal(fs.readFileSync(storage.path('apply-runs/a.json'), 'utf8'), 'written in the pause', 'the app\'s own file is untouched');
  assert.ok(changedHere(storage, cacheFolder(storage, 'acc_one')), 'and what changed since is carried later');
  assert.ok(!fs.existsSync(storage.path(FOLDER)), 'the copy is gone with the rest');
});

test('a move that stops in the pause leaves no second copy of the person\'s files behind', async () => {
  for (const passes of [[DONE, {ok: false, why: 'differs'}], [DONE, new Error('closed')]]) {
    const storage = home(), {options} = world(storage, {passes});
    assert.equal((await moveToOurServers(storage, options)).ok, false);
    assert.ok(fs.existsSync(storage.path(path.join(FOLDER, 'own.json'))));
    assert.ok(!fs.existsSync(storage.path(path.join(FOLDER, 'still'))));
  }
});

test('a copy that cannot be deleted just then (an open file on Windows) never leaves the app paused or changes the move\'s answer', async test => {
  const storage = home(), {options} = world(storage, {passes: [DONE, {ok: false, why: 'differs'}]}), remove = fs.rmSync;
  test.mock.method(fs, 'rmSync', (target, how) => {
    if (target === storage.path(path.join(FOLDER, 'still')) && fs.existsSync(target)) throw Object.assign(new Error('busy'), {code: 'EBUSY'});
    return remove(target, how);
  });
  const stopped = await moveToOurServers(storage, options);
  assert.deepEqual([stopped.ok, stopped.reason, pause.moving()], [false, 'differs', false]);
});

test('stopped anywhere before the commit: still on Notion, not paused, and the next try goes on with the same move', async () => {
  const cases = [[{answers: {begin: [GONE]}}, 'stopped'], [{answers: {begin: [{ok: false, status: 403}]}}, 'consent'], [{answers: {begin: [{ok: false, status: 409, why: 'other'}]}}, 'other'],
    [{passes: [new Error('offline')]}, 'stopped'], [{passes: [DONE, new Error('closed')]}, 'stopped'], [{passes: [DONE, {ok: false, why: 'differs'}]}, 'differs'],
    [{passes: [{ok: false, why: 'too big', files: ['cv.pdf']}]}, 'too big'], [{answers: {commit: [{ok: false, status: 409, why: 'counts'}]}}, 'counts']];
  for (const [how, reason] of cases) {
    const storage = home(), first = world(storage, how), stopped = await moveToOurServers(storage, first.options);
    assert.deepEqual([stopped.ok, stopped.reason, storage.settings().store, pause.moving()], [false, reason, 'notion', false], reason);
    const next = world(storage);
    assert.equal((await moveToOurServers(storage, next.options)).ok, true, reason);
    assert.equal(next.calls[0].body.moveId, first.calls[0].body.moveId, reason);
    assert.ok(cached(storage));
  }
});

test('a stop over differences says in the log how many in which table, and nothing else the engine sent', async () => {
  const differs = {applications: 2, own: 1, matches: 'SRE at Acme', 'job-1234': 5, events: 1.5};
  const storage = home(), {options} = world(storage, {passes: [DONE, {ok: false, why: 'differs', differs}]}), lines = [];
  const stopped = await moveToOurServers(storage, {...options, log: (_area, message, data) => lines.push([message, data])});
  assert.deepEqual([stopped, storage.settings().store], [{ok: false, reason: 'differs'}, 'notion']);
  assert.deepEqual(lines.filter(([message]) => message === 'move to the account stopped').map(([, data]) => data), [{why: 'differs', differs: {applications: 2, own: 1}}]);
});

test('a commit nobody answered: this computer is on the account and asks again until it is answered, never on Notion beside it', async () => {
  const storage = home(), {calls, options} = world(storage, {answers: {commit: [GONE]}});
  const moved = await moveToOurServers(storage, options);
  assert.deepEqual([moved.ok, moved.unconfirmed, noticeOf(storage)], [true, true, 'unconfirmed']);
  assert.deepEqual([storage.settings().store, standing(storage).state, calls.filter(each => each.act === 'commit').length], ['server', 'commit', 3]);
  assert.ok(calls.filter(each => each.act === 'commit').every(each => each.store === 'server'), 'switched before it asks: cut off here it does not go back to Notion');
  const later = world(storage, {answers: {commit: [GONE, OK]}});
  assert.equal(await finishMove(storage, {call: later.call}), 'waiting');
  assert.equal(await finishMove(storage, {call: later.call}), 'done');
  assert.deepEqual(later.calls[1].body, {moveId: calls[0].body.moveId, counts: HELD});
  assert.equal(await finishMove(storage, {call: later.call}), 'none');
});

test('refused at the commit: what was put in the account\'s folder is gone again and what lay there is back', async () => {
  for (const before of [null, 'an older copy']) {
    const storage = home(), folder = cacheFolder(storage, 'acc_one');
    if (before) { fs.mkdirSync(folder, {recursive: true}); fs.writeFileSync(path.join(folder, 'tracker.sqlite'), before); }
    const {options} = world(storage, {answers: {commit: [{ok: false, status: 409, why: 'counts'}]}});
    assert.equal((await moveToOurServers(storage, options)).ok, false);
    assert.equal(cached(storage) ? fs.readFileSync(path.join(folder, 'tracker.sqlite'), 'utf8') : null, before);
  }
});

test('once this computer is on the account the move never answers "stopped", whatever fails afterwards', async () => {
  const storage = home(), {options} = world(storage), save = storage.saveSettings.bind(storage);
  storage.saveSettings = change => { if (change.serverMove?.state === 'done') throw Object.assign(new Error('disk full'), {code: 'ENOSPC'}); return save(change); };
  const done = await moveToOurServers(storage, options);
  assert.deepEqual([done.ok, storage.settings().store, pause.moving()], [true, 'server', false]);
});

test('an older yes says private answers stay here: with it, or with none, nothing is asked of the account or sent', async () => {
  for (const yes of [null, {version: WHOLE_WORDS - 1}]) {
    const storage = home(), {asked, calls, options} = world(storage);
    storage.saveSettings({storeConsent: {yes}});
    assert.deepEqual([await moveToOurServers(storage, options), asked.length, calls.length, standing(storage)], [{ok: false, reason: 'consent'}, 0, 0, null]);
  }
});

test('offered only by hand, signed in and on Notion; the window hears each step, and a move cut off by a quit shows as stopped', async () => {
  const storage = home(), handlers = {}, told = [], site = {whole: false}, given = [];
  const consent = {agreedWhole: each => each.settings().storeConsent?.yes?.version === WHOLE_WORDS, consentState: async () => site, give: async (_storage, {version}) => { given.push(version); return {ok: true}; }};
  assert.equal(offered(storage), true);
  const start = DEMO => registerMoveData({DEMO, ipcMain: {handle: (name, work) => { handlers[name] = work; }}, storage, toWindow: (...said) => told.push(said), finish: async () => 'none', every: () => null, clock: () => 5, consent, back: async (_storage, {onStage}) => { onStage('copying'); return {ok: true, way: 'back'}; },
    move: async (_storage, {onStage, onProgress}) => { onStage('copying'); onProgress({entity: 'matches', done: 1, total: 2}); return {ok: true}; }});
  start(false);
  assert.deepEqual(await handlers.moveData(), {offered: true, ask: false, now: {state: 'start'}});
  assert.deepEqual(await handlers.moveDataStart(), {ok: true});
  const [, {story, ...rest}] = told.at(-1);
  assert.deepEqual([rest, story.part, story.done, story.total, story.step], [{state: 'copying', since: 5}, 'matches', 1, 2, 0]);
  storage.saveSettings({serverMove: {id: 'm', state: 'copying'}});
  assert.equal((await handlers.moveData()).now.state, 'stopped');
  storage.saveSettings({storeConsent: {yes: {version: WHOLE_WORDS - 1}}});
  assert.equal((await handlers.moveData()).offered, false, 'our site does not take that yes yet');
  site.whole = true;
  assert.equal((await handlers.moveData()).ask, true);
  assert.deepEqual([await handlers.moveDataAgree(), given], [{ok: true}, [WHOLE_WORDS]]);
  storage.saveSettings({store: 'server'});
  assert.deepEqual((({offered: may, back, ask}) => [may, back, ask])(await handlers.moveData()), [true, true, false]);
  assert.deepEqual([await handlers.moveDataStart(), told.at(-1)[1].back], [{ok: true, way: 'back'}, true]);
  storage.saveSettings({store: 'notion'});
  storage.setSecret('JOBADABRA_DEVICE_TOKEN', '');   // this computer is not signed in
  assert.deepEqual([await handlers.moveData(), await handlers.moveDataStart()], [{offered: false, notice: '', notice: ''}, {ok: false, reason: 'not offered'}]);
  storage.setSecret('JOBADABRA_DEVICE_TOKEN', 'DT1.a.b'); start(true);
  assert.deepEqual(await handlers.moveData(), {offered: false, notice: '', notice: ''});
});

test('the site\'s answer: only its own ok counts, and a page in between or a 5xx leaves it unknown', async () => {
  const storage = home(), sent = [];
  const answer = (status, body) => async (url, options) => { sent.push([url, options]); return {ok: status < 400, status, json: async () => { if (body === undefined) throw new Error('html'); return body; }}; };
  assert.deepEqual(await moveCall(storage, 'commit', {moveId: 'm', counts: HELD}, {fetcher: answer(200, {ok: true, state: 'moved'})}), {ok: true, state: 'moved'});
  assert.deepEqual([sent[0][1].redirect, JSON.parse(sent[0][1].body)], ['error', {do: 'commit', moveId: 'm', counts: HELD}]);
  for (const [status, body, seen] of [[200, undefined, 0], [503, {error: 'later'}, 0], [409, {why: 'counts'}, 409], [401, {}, 401]]) assert.equal((await moveCall(storage, 'commit', {}, {fetcher: answer(status, body)})).status, seen);
  assert.equal((await moveCall(storage, 'state', {}, {fetcher: async () => { throw new Error('offline'); }})).status, 0);
});

test('a file or a choice changed while the account is asked to take the move still counts as changed here, also when its answer comes later', async () => {
  const cache = storage => cacheFolder(storage, 'acc_one');
  const written = storage => { storage.writeText('cover-letter/letter.json', '{"text": "made up"}'); fs.writeFileSync(storage.path('cv.pdf'), 'written a moment ago'); storage.saveSettings({minFit: 70}); };
  for (const [during, answer] of [[null, OK], ['cover-letter/letter.json', OK], ['cv.pdf', OK], ['minFit', OK], ['all', GONE]]) {
    const storage = home(), {call, options} = world(storage, {answers: {commit: [answer]}});
    const asked = async (given, act, body) => {
      if (act === 'commit' && during === 'cover-letter/letter.json') storage.writeText('cover-letter/letter.json', '{"text": "made up"}');
      if (act === 'commit' && during === 'cv.pdf') fs.writeFileSync(storage.path('cv.pdf'), 'written a moment ago');
      if (act === 'commit' && during === 'minFit') storage.saveSettings({minFit: 70});
      if (act === 'commit' && during === 'all') written(storage);
      return call(given, act, body);
    };
    await moveToOurServers(storage, {...options, call: asked});
    if (answer === GONE) assert.equal(await finishMove(storage, {call: world(storage).call, log: () => {}}), 'done');
    assert.equal(changedHere(storage, cache(storage)), during !== null, `written during the commit: ${during}`);
  }
});

test('no move while an Apply with Claude session runs, and one started during the copy stops it before the switch', async () => {
  const storage = home(), first = world(storage);
  assert.deepEqual(await moveToOurServers(storage, {...first.options, claude: () => ['Acme']}), {ok: false, reason: 'claude', names: ['Acme']});
  assert.deepEqual([first.calls.length, first.asked.length, storage.settings().store], [0, 0, 'notion']);
  let open = [];
  const second = world(storage), run = async (...given) => { const said = await second.run(...given); if (second.asked.length === 2) open = ['Acme']; return said; };
  const done = await moveToOurServers(storage, {...second.options, run, claude: () => open});
  assert.deepEqual([done.reason, second.calls.map(each => each.act), storage.settings().store, pause.moving()], ['claude', ['begin'], 'notion', false]);
});

test('what stayed behind is in the log as counts by table and kind, never a name', async () => {
  const left = [{where: 'applications', kind: 'cv_not_fetched', what: 'Acme · SRE: its tailored CV'}, {where: 'agent_runs', kind: 'page_files', what: 'Acme'},
    {where: 'agent_runs', kind: 'page_files', what: 'Beta'}, {where: 'profile', what: 'scan.pdf'}, {where: 'Acme', kind: 'Beta', what: ''}];
  const storage = home(), {options} = world(storage, {passes: [DONE, {...DONE, left}]}), lines = [];
  assert.equal((await moveToOurServers(storage, {...options, log: (_area, message, data) => lines.push([message, data])})).ok, true);
  assert.deepEqual(lines.find(([message]) => message === 'moved to the account')[1].kinds,
    {'applications.cv_not_fetched': 1, 'agent_runs.page_files': 2, 'profile.text': 1, 'other.text': 1});
});

// Why (2 Jan 2027, the owner): "There should be at most 1 check after the move is done. And that's it."
test('one copy in the open with no comparing round, then one check in the pause', async () => {
  const storage = home(), {asked, options} = world(storage, {passes: [{ok: false, why: 'differs'}, DONE]});
  assert.equal((await moveToOurServers(storage, options)).ok, true);
  const rounds = args => args.includes('--rounds') ? args[args.indexOf('--rounds') + 1] : undefined;
  assert.deepEqual(asked.map(each => [each.paused, rounds(each.args), each.args.includes('--check')]), [[false, '1', false], [true, undefined, true]]);
});

test('what was read ahead goes to every pass of the move, and is deleted with the half copy once the move is done', async () => {
  const storage = home(), {asked, options} = world(storage);
  fs.mkdirSync(storage.path(AHEAD), {recursive: true});
  assert.equal((await moveToOurServers(storage, options)).ok, true);
  assert.deepEqual(asked.map(each => each.args[each.args.indexOf('--ahead') + 1]), [storage.path(AHEAD), storage.path(AHEAD)]);   // the copy in the open and the one in the pause
  assert.ok(!fs.existsSync(storage.path(AHEAD)));
  const without = home(), next = world(without);
  await moveToOurServers(without, next.options);
  assert.ok(!next.asked[0].args.includes('--ahead'));
});
