// The one Always on card: which way is running, which one it shows first, and that a way that is not open yet cannot be picked.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {choices, dataRow, notice, oursPickable, pill, running, startWay} from '../../../renderer/always-on-choice-words.js';

test('the running way is read from the two settings', () => {
  assert.equal(running({}), null);
  assert.equal(running({hostedOn: true}), 'ours');
  assert.equal(running({cloudRepo: 'me/always-on'}), 'own');
  assert.equal(running({hostedOn: true, cloudRepo: 'me/always-on'}), 'both', 'both on is a state of its own, not hidden');
});

test('the card opens on the running way, else ours when it is open, else the person\'s own', () => {
  assert.equal(startWay({now: 'own', open: true}), 'own');
  assert.equal(startWay({now: null, open: true}), 'ours');
  assert.equal(startWay({now: null, open: false}), 'own');
  assert.equal(startWay({now: 'both', open: true}), 'own', 'the own way has the way to turn it off');
});

test('our servers is not pickable and says why while the site is not open; the own way always is', () => {
  const [ours, own] = choices({open: false});
  assert.deepEqual([ours.id, ours.disabled, ours.note], ['ours', true, 'Not open yet']);
  assert.deepEqual([own.id, own.disabled], ['own', false]);
  assert.equal(choices({open: true})[0].disabled, false);
  const keyless = choices({open: true, canRun: false, canGetKey: true})[0];   // picking it gets the free key (owner, 13 Dec 2026)
  assert.deepEqual([keyless.disabled, keyless.note], [false, '']);
  assert.deepEqual([choices({open: false, canRun: false, canGetKey: true})[0].disabled], [true], 'a closed site stays closed');
  const noKey = choices({open: true, canRun: false})[0];   // the site is switched off for this run: no key to get
  assert.deepEqual([noKey.disabled, noKey.note], [true, 'Needs Built-in AI or a Pro plan']);
});

test('the pill and the notice say what runs, and nothing turns off by itself', () => {
  assert.deepEqual(pill(null), ['Off', 'neutral']);
  assert.deepEqual(pill('own'), ['On: your accounts', 'good']);
  assert.equal(notice({now: 'own', picked: 'own'}), '');
  assert.equal(notice({now: null, picked: 'ours'}), '');
  assert.deepEqual(pill('both'), ['On twice', 'warn']);
  assert.match(notice({now: 'both', picked: 'own'}), /every search happens twice/);
  assert.equal(notice({now: 'ours', picked: 'own'}), 'Always on runs on our servers now. To use your own accounts, turn it off there first.');
  assert.match(notice({now: 'own', picked: 'ours'}), /running on your own accounts.*stays on until you turn it off/);
});

test('the way that runs now stays pickable whatever the site and the key say (#3158)', () => {
  assert.equal(oursPickable({open: false, canRun: true, now: 'ours'}), true, 'hosted runs, site closed: it is where Always on is turned off');
  assert.equal(oursPickable({open: true, canRun: false, now: 'both'}), true);
  assert.equal(oursPickable({open: false, canRun: true, now: 'own'}), false);
  assert.equal(oursPickable({open: false, canRun: true, now: null}), false);
  const running = choices({open: false, canRun: false, now: 'ours'})[0];
  assert.deepEqual([running.disabled, running.note], [false, '']);
});

test('after an import, until our site answered, the badge says neither On nor Off; a GitHub of their own is known', async () => {
  const {unknown} = await import('../../../renderer/always-on-choice-words.js');
  assert.deepEqual([unknown({hosted: {on: false, unsure: true}, state: {settings: {}}}), unknown({hosted: {on: false}}), unknown({}), unknown({hosted: {unsure: true}, state: {settings: {cloud: {repo: 'me/jobs'}}}})], [true, false, false, false]);
});

test('after the move of the data the row says our servers, whatever searches, and never Notion', () => {
  for (const now of [null, 'ours', 'own', 'both']) assert.deepEqual(dataRow({store: 'server', now}), {badge: 'On our servers', line: ''});
});

test('Overview says where Always on runs as Automation does, and names GitHub only for a person on GitHub', async () => {
  const {overviewRun} = await import('../../../renderer/always-on-choice-words.js');
  const of = (hosted, cloud) => overviewRun({hosted, state: {settings: {cloud}}});
  assert.deepEqual([of({on: true}), of({on: false})], [['Always on', 'On: our servers'], ['Always on', 'Off — runs while the app is open']]);
  assert.deepEqual(of({on: false}, {repo: 'me/jobs'}), ['Always on: your GitHub', 'On — GitHub me/jobs']);
  assert.deepEqual(of({on: true}, {repo: 'me/jobs'}), ['Always on', 'On twice'], 'both ways at once is said, as Automation says it');
});
