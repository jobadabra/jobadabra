// A Stop on many hidden-browser applications at once (lib/background-stop.js): every page stops before any store write, each job is handed over with who stopped it, and a form in the
// person's own browser is not ours to hold.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {stopBackground} from '../../../lib/background-stop.js';

const rig = hold => {
  const did = [], items = {a: {id: 'a', stopSource: 'browser'}, b: {id: 'b', stopSource: 'user'}, c: {id: 'c'}};
  return {did, deps: {itemFor: id => items[id] || null, browser: () => ({hold: hold || (async ids => { did.push(['hold', ...ids]); })}), stopOne: async (id, by) => { did.push([id, by]); delete items[id].stopSource; return id === 'c' ? null : {ok: true}; }}};
};

test('the pages stop first, then each job is handed over with who stopped it', async () => {
  const {did, deps} = rig();
  assert.equal(await stopBackground(['a', 'b', 'c', 'mine'], deps), 2);
  assert.deepEqual(did, [['hold', 'a', 'b', 'c'], ['a', 'browser'], ['b', 'user'], ['c', 'unknown']]);
});

test('no hidden browser runs: the jobs are still handed over; nothing of ours marked: nothing is asked', async () => {
  const said = [], {did, deps} = rig(async () => { throw Object.assign(new Error('no browser'), {code: 'ENOENT'}); });
  assert.equal(await stopBackground(['a'], {...deps, log: (...line) => said.push(line)}), 1);
  assert.deepEqual(said, [], 'no page to stop: nothing to say');
  assert.equal(await stopBackground(['mine'], deps), 0);
  assert.deepEqual(did, [['a', 'browser']]);
});

test('pages that could not be held are said in the log, and the jobs are still handed over', async () => {
  const said = [], {deps} = rig(async () => { throw new Error('the worker did not answer'); });
  assert.equal(await stopBackground(['a', 'b'], {...deps, log: (...line) => said.push(line)}), 2);
  assert.equal(said.length, 1);
  assert.match(said[0][1], /could not be held.*did not answer/);
  assert.deepEqual(said[0][2], {forms: 2});
});

test('who stopped it reaches the job\'s own record: the app\'s Stop, Chrome\'s Cancel, Fill it again; a job on its way to the employer is left alone', async () => {
  const state = id => ({session: id, mode: 'auto', chosenAt: 'c1', owner: 'o1', state: id === 'sent' ? 'submitting' : 'filling'});
  const states = Object.fromEntries(['app', 'chrome', 'refill', 'card', 'sent'].map(id => [id, state(id)]));
  const records = Object.fromEntries(Object.keys(states).map(id => [id, {id, url: `https://jobs.example.test/${id}`, background: {}, outcome: '', ...(id === 'app' ? {stuck: 'stopped', stopSource: 'user'} : id === 'chrome' ? {stuck: 'stopped', stopSource: 'browser'} : {})}]));
  const controller = createBackgroundApplyController({}, {
    store: {read: async address => states[address.split('/').pop()],
      handoff: async (_address, id, _owner, reason, _prepare, stopSource) => (states[id] = {...states[id], state: 'needs_user_handoff', manualOverride: true, reason, stopSource})},
    browser: {start: async () => ({owner: 'o1'}), hold: async () => {}},
    terminals: {list: () => Object.values(records), record: id => records[id] || null, report: () => {}},
    config: () => ({mode: 'auto', chosenAt: 'c1', auto: {waitMin: 1}}), token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  assert.equal(await controller.stopMany(['app', 'chrome', 'sent']), 2);
  await controller.stopOne('refill', 'refill');
  await controller.stopOne('card');
  assert.deepEqual(Object.fromEntries(Object.values(records).map(each => [each.id, [each.background.reason, each.background.stopSource]])),
    {app: ['stopped', 'user'], chrome: ['stopped', 'browser'], refill: ['stopped', 'refill'], card: ['stopped', 'user'], sent: [undefined, undefined]});
});
