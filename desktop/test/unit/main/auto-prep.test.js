// Interview prep built ahead (lib/auto-prep.js): which Focus items get a kit, once per reason; the Settings switch; one build per job at a time.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildOnce, due, keyOf, pass} from '../../../lib/auto-prep.js';

const prepare = (id, extra = {}) => ({kind: 'prepare', page_id: id, at: '2026-12-10T10:00:00Z', prep_at: '', prep_stale: false, prep_since: '', ...extra});
const store = (settings = {}) => {
  let saved = {...settings};
  return {settings: () => saved, saveSettings: patch => { saved = {...saved, ...patch}; return saved; }};
};

test('a coming interview with no kit, or a stale one, is due; a current kit, another kind or one already tried is not', () => {
  const items = [prepare('none'), prepare('stale', {prep_at: '2026-12-01', prep_stale: true, prep_since: '2026-12-03'}),
    prepare('current', {prep_at: '2026-12-02'}), {kind: 'reply', page_id: 'reply'}, prepare('tried')];
  assert.deepEqual(due(items, {[keyOf(prepare('tried'))]: '2026-12-04'}).map(item => item.page_id), ['none', 'stale']);
});

test('a new reason (the interview booked again) makes a tried job due again', () => {
  const tried = {[keyOf(prepare('a'))]: 'x'};
  assert.equal(due([prepare('a')], tried).length, 0);
  assert.equal(due([prepare('a', {prep_at: '2026-12-01', prep_stale: true, prep_since: '2026-12-05'})], tried).length, 1);
});

test('the soonest interview is built first', () => {
  assert.deepEqual(due([prepare('late', {at: '2026-12-20T10:00:00Z'}), prepare('soon', {at: '2026-12-06T10:00:00Z'})]).map(item => item.page_id), ['soon', 'late']);
});

test('a pass builds each due kit once, remembers it and tells the window; the next pass builds nothing', async () => {
  const storage = store(), built = [], told = [];
  const deps = {storage, ready: () => true, readFocus: async () => ({ok: true, focus: {items: [prepare('a'), prepare('b')]}}),
    build: async id => { built.push(id); return {ok: id === 'a', needs_description: id === 'b'}; }, toWindow: (name, value) => told.push([name, value])};
  assert.deepEqual(await pass(deps), ['a', 'b']);
  assert.deepEqual(built, ['a', 'b']);
  assert.deepEqual(told, [['prepBuilt', {pageId: 'a', ok: true}], ['prepBuilt', {pageId: 'b', ok: false}]]);
  assert.deepEqual(await pass(deps), []);   // b needs its description: not asked again every half hour
  assert.equal(built.length, 2);
});

test('the Settings switch off, or no AI, builds nothing and reads nothing', async () => {
  let reads = 0;
  const deps = {readFocus: async () => { reads += 1; return {ok: true, focus: {items: [prepare('a')]}}; }, build: async () => assert.fail('built')};
  assert.deepEqual(await pass({...deps, storage: store({autoPrep: false}), ready: () => true}), []);
  assert.deepEqual(await pass({...deps, storage: store(), ready: () => false}), []);
  assert.equal(reads, 0);
});

test('a click while the same kit builds joins that build: one AI call', async () => {
  let calls = 0, finish;
  const build = () => { calls += 1; return new Promise(resolve => { finish = resolve; }); };
  const first = buildOnce('job', build), second = buildOnce('job', build);
  await new Promise(resolve => setImmediate(resolve));   // the build starts on the next tick
  finish({ok: true});
  assert.deepEqual(await Promise.all([first, second]), [{ok: true}, {ok: true}]);
  assert.equal(calls, 1);
  const again = buildOnce('job', async () => { calls += 1; return {ok: true}; });   // finished: a later click builds anew
  await again;
  assert.equal(calls, 2);
});
