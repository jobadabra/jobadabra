// The window's side of feature steps (renderer/feature-signals.js): a button counts as seen only when the person could read it, once, and only its feature's name is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {FEATURES} from '../../../lib/feature-rules.js';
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

// Why (13 Dec 2026): the Calendar was looked for as a menu entry, which it had stopped being on 3 Dec, so everyone would have read as "never saw it".
test('every listed button is in the page or is built in code, so none reads as never seen because its name is gone', () => {
  const here = new URL('../../../renderer/', import.meta.url), html = fs.readFileSync(new URL('index.html', here), 'utf8');
  const code = ['', 'pages/', 'job-drawer/'].flatMap(dir => fs.readdirSync(new URL(dir || '.', here)).filter(name => name.endsWith('.js')).map(name => fs.readFileSync(new URL(dir + name, here), 'utf8'))).join('\n');
  for (const selector of Object.values(BUTTONS).flatMap(list => list.split(', '))) {
    const [, id, attribute, value] = /^#([\w-]+)$|^\[([\w-]+)="([\w-]+)"\]$/.exec(selector.replace(/^(#[\w-]+)$/, '$1')) || assert.fail(`a shape this test cannot look up: ${selector}`);
    const found = id ? html.includes(`id="${id}"`) : attribute === 'data-feature' ? code.includes(`dataset.feature = '${value}'`) || code.includes(`feature: '${value}'`)
      : attribute === 'data-service' ? code.includes(`{id: '${value}', name: `) : html.includes(`${attribute}="${value}"`);
    assert.ok(found, selector);
  }
});

test('opening the Calendar tab, from its button, a notification or \u2318K, tells it was used', async () => {
  const sent = []; globalThis.window = {pilot: {state: async () => ({settings: {}, secrets: {}}), usage: async item => { sent.push(item); }}}; globalThis.document = {dispatchEvent() {}, querySelectorAll: () => [], getElementById: () => null};
  try {
    const {pageOf, showIvTab} = await import('../../../renderer/pages/interview-tabs.js');
    showIvTab('recordings'); assert.deepEqual(sent, []);
    assert.equal(pageOf('calendar'), 'interviews');
    assert.deepEqual(sent, [{kind: 'feature', feature: 'calendar', act: 'pressed'}]);
  } finally { delete globalThis.window; delete globalThis.document; }
});
