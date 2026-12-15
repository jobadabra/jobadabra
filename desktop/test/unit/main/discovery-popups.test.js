// lib/discovery-popups.js and lib/discovery-config.js on a fake clock: after an hour of use the first feature that is off; never two in a day; never over another unasked
// thing of the day; each feature at most twice, 14 days apart; the owner's settings from the pack, a bad one ignored; only names and the version are sent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDiscovery} from '../../../lib/discovery-popups.js';
import {DEFAULTS, FILE, cleanConfig, discoveryConfig} from '../../../lib/discovery-config.js';

const HOUR = 3600, DAY = 86400000;
function world({files = {}, free = true, settings = {setupDone: true}} = {}) {
  let t = Date.parse('2026-12-15T09:00:00'), dayFree = free;
  const sent = [], storage = {settings: () => settings, readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  const day = {free: () => dayFree, take: () => { dayFree = false; }};
  const make = () => createDiscovery({storage, day, track: (name, props) => sent.push([name, props]), now: () => t});
  return {files, sent, make, later: ms => { t += ms; dayFree = true; }, takeDay: () => { dayFree = false; }};
}
const off = (...names) => feature => names.includes(feature);

test('nothing before an hour of use that day; then the first feature in the order that is off', async () => {
  const w = world(), d = w.make();
  d.used(59 * 60);
  assert.equal(await d.due(), false, 'not due: the pack is not even read (review of #4790)');
  assert.equal(await d.next(off('gmail', 'linkedin')), null, '59 minutes');
  d.used(60);
  assert.equal(await d.due(), true);
  assert.deepEqual(await d.next(off('gmail', 'linkedin')), {feature: 'linkedin', cfg: 1});
  assert.deepEqual(await d.next(off('always_on')), {feature: 'always_on', cfg: 1}, 'a feature already on is skipped');
});

test('never two in a day, and never over another unasked thing of the day', async () => {
  const w = world(), d = w.make();
  d.used(2 * HOUR);
  d.shown((await d.next(off('linkedin', 'gmail'))).feature);
  assert.equal(await d.next(off('gmail')), null, 'one a day');
  const other = world(); other.takeDay(); const e = other.make(); e.used(2 * HOUR);
  assert.equal(await e.next(off('gmail')), null, 'a hint or a connection pop-up had the day');
});

test('at most twice per feature, 14 days apart; use time starts again each day', async () => {
  const w = world(), d = w.make(), only = off('gmail');
  d.used(HOUR); d.shown((await d.next(only)).feature); d.answer('gmail', 'not_now');
  w.later(DAY); d.used(HOUR);
  assert.equal(await d.next(only), null, 'not before 14 days');
  w.later(13 * DAY);
  assert.equal(await d.next(only), null, 'a new day: no use yet');
  d.used(HOUR);
  d.shown((await d.next(only)).feature);
  w.later(30 * DAY); d.used(HOUR);
  assert.equal(await d.next(only), null, 'asked twice: never again');
  assert.deepEqual(w.sent.map(([name, {feature, answer, cfg}]) => [name, feature, answer, cfg]), [['discovery', 'gmail', 'shown', 1], ['discovery', 'gmail', 'not_now', 1], ['discovery', 'gmail', 'shown', 1]]);
});

test('the state survives a restart; nothing before setup is done', async () => {
  const w = world(); w.make().used(HOUR);
  assert.deepEqual(await w.make().next(off('linkedin')), {feature: 'linkedin', cfg: 1});
  const fresh = world({settings: {setupDone: false}}), d = fresh.make(); d.used(2 * HOUR);
  assert.equal(await d.next(off('linkedin')), null);
});

test('the owner\'s settings from the pack: order, a feature off, the numbers; a bad copy is ignored', async () => {
  const tuned = {...DEFAULTS, version: 3, order: ['gmail', 'linkedin'], off: ['always_on'], useMinutes: 30, dailyCap: 2};
  const w = world({files: {[FILE]: JSON.stringify(tuned)}}), d = w.make();
  d.used(30 * 60);
  assert.deepEqual(await d.next(off('linkedin', 'gmail', 'always_on')), {feature: 'gmail', cfg: 3});
  d.shown('gmail');
  assert.deepEqual(await d.next(off('linkedin', 'always_on')), {feature: 'linkedin', cfg: 3}, 'a cap of 2: a second the same day');
  d.shown('linkedin');
  assert.equal(await d.next(off('always_on')), null, 'off in the settings');
  assert.deepEqual(discoveryConfig({readText: () => JSON.stringify({...tuned, maxAsks: 50})}), DEFAULTS, 'outside the limits: the built-in values');
  assert.equal(cleanConfig({...DEFAULTS, order: ['nope']}).order[0], 'linkedin');
});

test('only the feature\'s name, the answer and the version are sent', async () => {
  const w = world(), d = w.make();
  d.used(HOUR); d.shown('linkedin'); d.answer('linkedin', 'accepted'); d.answer('linkedin', 'Sure!'); d.answer('not-a-feature', 'accepted');
  assert.deepEqual(w.sent.map(([, props]) => Object.keys(props).sort().join()), ['answer,cfg,feature', 'answer,cfg,feature']);
});
