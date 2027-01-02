// Guard: data. The move to our servers and the way back, cut off at every call to the site, every engine run and every note of where it stands (lib/server-move.js, server-move-back.js).
// Why (Scout feed coverage, 1 Jan 2027): the trials cut it at a few chosen points and missed four faults at the others. Made-up data; the account here keeps the real site's rules (jobadabra-web shared/store/move.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {FOLDER, putInPlace} from '../../../lib/home-move.js';
import * as pause from '../../../lib/moving-pause.js';
import {moveBackToThisComputer} from '../../../lib/server-move-back.js';
import {finishMove, moveToOurServers, noticeOf, standing} from '../../../lib/server-move.js';
import {WHOLE_WORDS} from '../../../lib/store-consent.js';
import {createStorage} from '../../../lib/storage.js';
import {cacheFolder} from '../../../lib/store/server.js';

const QUIT = new Error('the app was closed'), NOTHING = {ok: false, status: 0};
const write = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text); };
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

/** One computer and its account. `cut` {at, how}: the step (calls, runs and notes counted together) where it is cut: 'before' or 'after' the work, or 'quit before' / 'quit after', from which on nothing runs. */
function world({start = 'notion', refuse = {}} = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-cut-')), {encrypt: v => v, decrypt: v => v});
  for (const [name, value] of [['NOTION_TOKEN', 'ntn_test'], ['JOBADABRA_DEVICE_TOKEN', 'DT1.a.b'], ['JOBADABRA_DEVICE_ACCOUNT', 'acc_one']]) storage.setSecret(name, value);
  storage.saveSettings({store: start, notionIds: {NOTION_PROFILE_PAGE_ID: 'page'}, storeConsent: {yes: {version: WHOLE_WORDS}}, ...(start === 'server' && {serverMove: {id: 'there', to: 'server', state: 'done'}})});
  const cache = path.join(cacheFolder(storage, 'acc_one'), 'tracker.sqlite'), local = storage.path('data/tracker.sqlite'), filling = path.join(storage.path(FOLDER), path.relative(storage.path('data'), cache));
  const site = start === 'server' ? {state: 'moved', done: 'there', data: 'jobs'} : {state: 'mac', data: ''};
  if (start === 'server') write(cache, 'jobs');
  const w = {storage, site, steps: 0, cut: null, dead: false, refuse};
  const step = async (work, none) => {
    if (w.dead) throw QUIT;
    const {how = ''} = w.cut?.at === w.steps++ ? w.cut : {}, quit = how.startsWith('quit');
    if (how.endsWith('before')) { if (quit) { w.dead = true; throw QUIT; } return none(); }
    const done = work();
    if (how && w.cut.quietly) { w.cut.quietly(); return done; }
    if (how.endsWith('after')) { if (quit) { w.dead = true; throw QUIT; } return none(); }
    return done;
  };
  const save = storage.saveSettings.bind(storage);
  storage.saveSettings = patch => {   // not awaited by the app, so the same as step() without a promise
    if (w.dead) throw QUIT;
    if (!('serverMove' in patch)) return save(patch);
    const {how = ''} = w.cut?.at === w.steps++ ? w.cut : {};
    if (how === 'quit before') { w.dead = true; throw QUIT; }
    const saved = save(patch);
    if (how && w.cut.quietly) w.cut.quietly();
    if (how === 'quit after') { w.dead = true; throw QUIT; }
    return saved;
  };
  const no = why => ({ok: false, status: 409, why});
  const rules = {
    state: () => ({ok: true, state: site.state, moveId: site.state === 'moving' ? site.moveId : site.done, ...(site.state === 'moving' && {to: site.to})}),
    begin: ({moveId, to}) => {
      if (site.state === 'moving') return site.moveId === moveId && site.to === to ? {ok: true} : no('other');
      if (site.done === moveId) return no('done');
      if (to === 'server' ? site.state === 'moved' : site.state !== 'moved') return no(to === 'server' ? 'moved' : 'not moved');
      Object.assign(site, {state: 'moving', moveId, to}, to === 'server' && {data: ''});
      return {ok: true};
    },
    commit: ({moveId}) => {
      if (site.state !== 'moving') return site.done === moveId ? {ok: true} : no('other');
      if (site.moveId !== moveId) return no('other');
      Object.assign(site, {state: site.to === 'server' ? 'moved' : 'mac', done: moveId});
      return {ok: true};
    },
    drop: ({moveId}) => {
      if (site.state !== 'moving') return site.done === moveId ? no('done') : {ok: true};
      if (site.moveId !== moveId) return no('other');
      Object.assign(site, {state: site.to === 'server' ? 'mac' : 'moved'}, site.to === 'server' && {data: ''});
      return {ok: true};
    },
  };
  const call = (_storage, act, body) => step(() => { w.onCall?.(act); const said = w.refuse[act]; return (Array.isArray(said) ? said.shift() : said) || rules[act](body); }, () => NOTHING);
  const run = async (_storage, args) => step(() => {
    const from = args[args.indexOf('--from') + 1];
    if (args.includes('notion')) { site.data = 'jobs'; write(filling, 'jobs'); } else {
      if (from === 'server') site.data = read(cache);   // what was written here goes up first
      write(path.join(storage.path(FOLDER), 'tracker.sqlite'), from === 'cache' ? read(cache) : site.data);
    }
    return {code: 0, stdout: JSON.stringify({ok: true, counts: {applications: 2}, held: {applications: 2}, joined: [], left: []})};
  }, () => { throw new Error('offline'); });
  const quiet = {call, log: () => {}, wait: async () => {}};
  w.there = () => moveToOurServers(storage, {...quiet, run, boardsOf: async () => undefined});
  w.back = () => moveBackToThisComputer(storage, {...quiet, run, level: async () => ({failed: []})});
  w.finish = () => finishMove(storage, quiet);
  w.home = () => storage.settings().store;
  w.data = () => ({notion: () => 'jobs', server: () => read(cache), sqlite: () => read(local)})[w.home()]();
  w.writeHere = () => write(w.home() === 'server' ? cache : local, `${w.data()}, later`);
  w.restart = () => { w.cut = null; w.dead = false; };
  w.marked = () => fs.existsSync(path.join(path.dirname(cache), 'move-not-confirmed'));
  return w;
}
const attempt = async work => { try { return await work(); } catch (error) { if (error !== QUIT) throw error; return null; } };
/** Exactly one place takes changes: on Notion or on this computer, the account is not the home too; on our servers, this computer has it whole. */
function oneHome(w, what) {
  assert.ok(w.data()?.startsWith('jobs'), `${what}: whole`);
  if (w.home() === 'notion') assert.notEqual(w.site.state, 'moved', `${what}: not on Notion beside the account`);
  if (w.home() === 'server' && w.site.state !== 'moved') assert.ok(w.marked() || standing(w.storage)?.to === 'mac', `${what}: the copy here is kept until the account confirmed`);
  assert.equal(pause.moving(), false, `${what}: not paused`);
}
const HOW = ['before', 'after', 'quit before', 'quit after'];

for (const [name, start, go, goal] of [['there', 'notion', 'there', 'server'], ['back', 'server', 'back', 'sqlite']]) {
  test(`the way ${name}, cut at every step: one home, nothing lost, and the next start ends it`, async () => {
    const whole = world({start});
    assert.equal((await whole[go]()).ok, true);
    assert.ok(whole.steps >= 7, String(whole.steps));
    for (let at = 0; at < whole.steps; at++) {
      for (const how of HOW) {
        const w = world({start}), what = `${name} ${at} ${how}`;
        w.cut = {at, how};
        await attempt(w[go]);
        oneHome(w, what);
        w.restart();
        if (w.home() !== 'notion') w.writeHere();
        const wrote = w.data();
        await w.finish();
        oneHome(w, what);
        if (w.home() !== goal) assert.equal((await w[go]()).ok, true, what);
        assert.equal(await w.finish(), 'none', what);
        assert.deepEqual([w.home(), w.data(), w.site.state, standing(w.storage).state, w.marked()], [goal, wrote, goal === 'server' ? 'moved' : 'mac', 'done', false], what);
      }
    }
  });
}

test('after a try without an answer no refusal is believed but the account\'s own word, and "too many" is never a no', async () => {
  for (const done of [true, false]) {
    for (const status of [401, 403, 404, 409, 429]) {
      const w = world(), what = `${done ? 'done' : 'not done'}, then ${status}`, said = {ok: false, status, why: status === 409 ? 'counts' : ''};
      const commits = [() => { if (done) Object.assign(w.site, {state: 'moved', done: w.site.moveId}); return NOTHING; }, () => said];
      w.refuse = {get commit() { return commits.length ? commits.shift()() : null; }};
      await w.there();
      assert.deepEqual([w.home(), standing(w.storage).state], ['server', status === 429 ? 'done' : 'commit'], what);   // 429: asked once more at once, and answered
      oneHome(w, what);
      w.writeHere();
      assert.equal(await w.finish(), status === 429 ? 'none' : 'done', what);
      assert.deepEqual([w.site.state, w.marked(), w.data()], ['moved', false, 'jobs, later'], what);
    }
  }
  const busy = world({refuse: {commit: {ok: false, status: 429}}});
  await busy.there();
  assert.deepEqual([busy.home(), standing(busy.storage).state], ['server', 'commit'], 'asked again later');
});

test('a move the account refuses for good: nothing goes back to Notion by itself, and the way back makes this computer the home with what was written since', async () => {
  for (const [why, status, after] of [['counts', 409, w => w.site], ['other', 409, w => Object.assign(w.site, {state: 'mac', moveId: undefined})], ['other', 409, w => Object.assign(w.site, {moveId: 'another computer'})]]) {
    const w = world({refuse: {commit: NOTHING}}), what = `${status} ${why}`;
    await w.there();
    w.writeHere();
    after(w); const was = {...w.site};
    w.refuse = {commit: {ok: false, status, why}};
    assert.equal(await w.finish(), 'refused', what);
    assert.deepEqual([w.home(), w.data(), w.marked()], ['server', 'jobs, later', true], what);
    w.cut = {at: w.steps + 3, how: 'quit after'};   // closed in the middle of it
    await attempt(w.back); w.restart();
    assert.equal(w.data(), 'jobs, later', what);
    if (w.home() === 'server') assert.equal((await w.back()).ok, true, what);
    await w.finish();
    assert.deepEqual([w.home(), w.data(), standing(w.storage)], ['sqlite', 'jobs, later', null], what);
    assert.deepEqual([w.site.state, w.site.moveId], was.moveId === 'another computer' ? ['moving', was.moveId] : ['mac', was.moveId], `${what}: another computer's move is left alone, ours does not hold the account`);
  }
});

test('the account\'s copy is dropped only after this computer has everything, and never on an unclear answer or once it is the home', async () => {
  const refused = async () => { const w = world({refuse: {commit: NOTHING}}); await w.there(); w.refuse = {commit: {ok: false, status: 409, why: 'counts'}}; return w; };
  const unclear = await refused();
  unclear.refuse.state = [null, {ok: false, status: 404}];   // clear for the refusal, a proxy's page when the copy should go
  assert.equal((await unclear.back()).ok, true);
  assert.deepEqual([unclear.home(), unclear.site.state, standing(unclear.storage).state], ['sqlite', 'moving', 'drop']);
  assert.equal(await unclear.finish(), 'done');
  assert.equal(unclear.site.state, 'mac');
  const late = await refused();
  late.refuse.state = [null, () => 0];
  late.refuse.state[1] = {ok: true, state: 'moved', moveId: standing(late.storage).id};
  Object.assign(late.site, {data: 'jobs'});
  assert.equal((await late.back()).ok, true);
  assert.equal(late.site.data, 'jobs', 'not dropped');
});

test('another account signed in at any step: nothing of it is read into place, replaced or dropped, and the first account back ends the move', async () => {
  for (const [go, start, goal] of [['there', 'notion', 'server'], ['back', 'server', 'sqlite']]) {
    const whole = world({start});
    await whole[go]();
    for (let at = 0; at < whole.steps; at++) {
      const w = world({start}), what = `${go}, another account after step ${at}`, asked = [];
      w.cut = {at, how: 'after', quietly: () => w.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_two')};
      w.onCall = act => { if (w.storage.secret('JOBADABRA_DEVICE_ACCOUNT') === 'acc_two') asked.push(act); };
      await w[go]();
      const begun = standing(w.storage);
      await w.finish();
      if (['commit', 'drop'].includes(begun?.state)) assert.deepEqual([asked, (await w.back()).ok, standing(w.storage)], [[], false, begun], what);
      w.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_one'); w.cut = null; w.onCall = null;
      oneHome(w, what);
      await w.finish();
      if (w.home() !== goal) assert.equal((await w[go]()).ok, true, what);
      assert.deepEqual([w.home(), w.data(), w.site.state, standing(w.storage).state], [goal, 'jobs', goal === 'server' ? 'moved' : 'mac', 'done'], what);
    }
  }
});

test('a refused move with another account signed in: the way back takes nothing of that account', async () => {
  const w = world({refuse: {commit: NOTHING}});
  await w.there();
  w.writeHere();
  write(path.join(cacheFolder(w.storage, 'acc_two'), 'tracker.sqlite'), '');
  w.refuse = {}; Object.assign(w.site, {state: 'mac', moveId: '', done: ''});   // that account knows no such move
  w.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_two');
  assert.deepEqual([await w.finish(), await w.back(), w.home()], ['waiting', {ok: false, reason: 'account'}, 'server']);
  assert.equal(standing(w.storage).account, 'acc_one');
  w.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_one');
  assert.equal((await w.back()).ok, true);
  assert.deepEqual([w.home(), w.data()], ['sqlite', 'jobs, later']);
});

test('another computer moving back does not make this one\'s unconfirmed move "gone"', async () => {
  const w = world({refuse: {commit: NOTHING}});
  await w.there();
  w.refuse = {}; Object.assign(w.site, {state: 'moving', to: 'mac', moveId: 'theirs', done: standing(w.storage).id});
  assert.deepEqual([await w.finish(), standing(w.storage).state, standing(w.storage).refused, w.marked()], ['waiting', 'commit', undefined, true]);
});

test('only a whole copy is put in place of a home', () => {
  const w = world({start: 'sqlite'});
  write(w.storage.path('data/tracker.sqlite'), 'jobs');
  for (const checked of [undefined, {ok: false, why: 'empty'}]) assert.throws(() => putInPlace(w.storage, new Date(0), checked));
  assert.equal(w.data(), 'jobs');
});

test('signed out, or asked for the yes again, an unconfirmed move waits and says which; with that done it ends', async () => {
  for (const [status, waiting, notice] of [[401, 'signed out', 'signedOut'], [403, 'consent', 'consentAgain']]) {
    const w = world({refuse: {commit: NOTHING}});
    await w.there();
    w.writeHere();
    w.refuse = {commit: {ok: false, status}};
    assert.deepEqual([await w.finish(), standing(w.storage).waiting, noticeOf(w.storage), standing(w.storage).refused], ['waiting', waiting, notice, undefined], waiting);
    assert.deepEqual(await w.back(), {ok: false, reason: waiting}, waiting);
    assert.deepEqual([w.home(), w.data(), w.marked()], ['server', 'jobs, later', true], waiting);
    w.refuse = {};
    assert.deepEqual([await w.finish(), noticeOf(w.storage), w.site.state, w.marked()], ['done', '', 'moved', false], waiting);
  }
});

test('what a half-done move says: sign in, another account, or that our servers did not take it', async () => {
  const w = world({refuse: {commit: NOTHING}});
  await w.there();
  assert.equal(noticeOf(w.storage), 'unconfirmed');   // the commit got no answer: this computer is on the account, and "moved" is not to be said until the site has
  w.storage.setSecret('JOBADABRA_DEVICE_TOKEN', '');
  assert.equal(noticeOf(w.storage), 'signedOut');
  w.storage.setSecret('JOBADABRA_DEVICE_TOKEN', 'DT1.a.b');
  w.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_two');
  assert.equal(noticeOf(w.storage), 'otherAccount');
  w.storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_one');
  w.refuse = {commit: {ok: false, status: 409, why: 'counts'}}; w.site.state = 'mac'; w.site.moveId = '';
  await w.finish();
  assert.equal(noticeOf(w.storage), 'refusedMove');
});
