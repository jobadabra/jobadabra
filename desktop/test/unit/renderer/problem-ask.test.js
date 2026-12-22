// The ask after a detector trips (renderer/pages/problem-ask.js): one toast a day at most, never again for a check the person closed, only for checks about one application, and every sentence exists in all seven languages.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ASKS, createProblemAsk} from '../../../renderer/pages/problem-ask.js';
import {CHECKS} from '../../../renderer/state-checks.js';
import {messages} from '../../../i18n/catalogs/pages/report.js';

const DAY = 24 * 3_600_000, T0 = Date.parse('2026-12-22T09:00:00Z');
function rig() {
  const kept = new Map(), said = [], reported = [];
  let now = T0;
  const ask = createProblemAsk({store: {getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)}, now: () => now, say: one => said.push(one), report: id => reported.push(id)});
  return {ask, said, reported, later: ms => { now += ms; }};
}

test('one ask a day at most, with the sentence of its check; Report this opens that application\'s report', () => {
  const r = rig();
  assert.equal(r.ask({check: 'ready-open-question', key: 's1'}), true);
  assert.equal(r.ask({check: 'two-states', key: 's2'}), false, 'the same day: nothing');
  assert.deepEqual(r.said.map(one => [one.check, one.words]), [['ready-open-question', 'askReadyOpen']]);
  r.said[0].report();
  assert.deepEqual(r.reported, ['s1']);
  r.later(DAY);
  assert.equal(r.ask({check: 'two-states', key: 's2'}), true, 'the next day');
});

test('a check closed with × is never asked about again; another check still is', () => {
  const r = rig();
  r.ask({check: 'ready-open-question', key: 's1'});
  r.said[0].notNow();
  r.later(3 * DAY);
  assert.equal(r.ask({check: 'ready-open-question', key: 's1'}), false);
  assert.equal(r.ask({check: 'filling-nobody', key: 's3'}), true);
});

test('only checks about one application ask: a tab\'s number, a cancelled job and an unknown check do not; a broken store never throws', () => {
  const r = rig();
  for (const found of [{check: 'counter-rows', key: 'tab:needs'}, {check: 'cancelled-returns', key: 'cancelled:x'}, {check: 'ready-open-question', key: ''}, {check: 'nope', key: 's1'}]) assert.equal(r.ask(found), false);
  assert.equal(r.said.length, 0);
  const broken = createProblemAsk({store: {getItem() { throw new Error('no storage'); }, setItem() {}}, say() {}, report() {}});
  assert.equal(broken({check: 'two-states', key: 's1'}), false);
});

test('every asking check is a real check, and its words, the title, the tail and the update report\'s words exist in all seven languages', () => {
  for (const check of Object.keys(ASKS)) assert.ok(Object.hasOwn(CHECKS, check), check);
  for (const [locale, words] of Object.entries(messages)) for (const key of [...Object.values(ASKS), 'askTitle', 'askTail', 'updateButton', 'updateTitle', 'sentUpdate']) assert.ok(words[key], `${locale}.${key}`);
});
