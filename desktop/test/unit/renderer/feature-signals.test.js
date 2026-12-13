// The window's side of feature steps (renderer/feature-signals.js): a button counts as seen only when the person could read it, once, and only its feature's name is sent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FEATURES} from '../../../lib/feature-steps.js';
import {BUTTONS, createLooker, inSight} from '../../../renderer/feature-signals.js';

const view = {innerWidth: 1000, innerHeight: 800};
const button = (box, inside = []) => ({getBoundingClientRect: () => ({left: 0, top: 0, width: 100, height: 40, ...box}), contains: node => inside.includes(node)});

test('in sight: drawn, in the window, nothing over it; its own icon on top is still the button', () => {
  const icon = {}, dialog = {}, one = button({left: 100, top: 100}, [icon]), on = top => ({elementFromPoint: () => top});
  assert.equal(inSight(one, on(one), view), true); assert.equal(inSight(one, on(icon), view), true);
  assert.equal(inSight(one, on(dialog), view), false, 'a dialog lies over it');
  const card = {}; one.parentElement = card;
  assert.equal(inSight(one, on(card), view), true, 'a disabled button lets the point through to its row');
  for (const box of [{width: 0}, {top: 900}, {top: -90}, {left: 1200}]) { const away = button(box); assert.equal(inSight(away, on(away), view), false, JSON.stringify(box)); }
});

test('each feature is told once, and the looking ends when all were seen', () => {
  const sent = [], there = new Set(), looker = createLooker({send: item => sent.push(item), find: selector => (there.has(selector) ? ['x'] : []), visible: () => true, buttons: {record: '#a', prep: '#b'}});
  assert.equal(looker.look(), 2); there.add('#a'); assert.equal(looker.look(), 1); looker.look(); there.add('#b'); assert.equal(looker.look(), 0);
  assert.deepEqual(sent, [{kind: 'feature', feature: 'record', act: 'seen'}, {kind: 'feature', feature: 'prep', act: 'seen'}]);
});

test('a press tells the feature of the marked button it landed in, and nothing elsewhere', () => {
  const sent = [], looker = createLooker({send: item => sent.push(item), find: () => [], visible: () => false, buttons: {record: '#a', prep: '#b'}});
  looker.press({closest: selector => selector === '#b'}); looker.press({closest: () => null}); looker.press(null);
  assert.deepEqual(sent, [{kind: 'feature', feature: 'prep', act: 'pressed'}]);
});

test('every feature the app tells has its button here, and the other way round', () => assert.deepEqual(Object.keys(BUTTONS).sort(), Object.keys(FEATURES).sort()));
