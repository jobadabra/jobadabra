// The extension's state pill, drawn by the real stateLine (renderer/state-line.js): green only while the copy is not known to be behind.
// Why (13 Dec 2026, owner, on a green "Connected · v0.9.786 · update available": "if it's in this state, it should be a different color").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readScreenSource} from '../../static-screen-source.js';
import {extensionFrom} from '../../../renderer/service-status.js';
import {standingTone, versionWords} from '../../../renderer/extension-update-view.js';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('the tone follows the standing, and only a copy that is connected has one', () => {
  const at = Date.parse('2026-12-13T10:00:00Z'), tone = (standing, seen = {at, version: '0.9.786'}) => standingTone(extensionFrom({standing, installed: [], seen, at}));
  assert.equal(tone('current'), '');
  assert.equal(tone(''), '', 'the store did not answer: no claim');
  assert.equal(tone('update'), 'warn');
  assert.equal(tone('reload'), 'warn');
  assert.equal(tone('on-way'), 'info', 'nothing to press yet');
  assert.equal(tone('update', null), '', 'not connected: the state\'s own look');
});

test('behind is amber with the warning icon, on its way is blue, current is green with the check', async t => {
  class Node {}
  const element = tag => Object.assign(new Node(), {tag, className: '', textContent: '', children: [], dataset: {}, style: {}, classList: {add() {}, remove() {}, toggle() {}}, append(...nodes) { this.children.push(...nodes); },
    addEventListener() {}, setAttribute() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => []});
  const stubs = {Node,
    document: {getElementById: () => element(), querySelector: () => null, querySelectorAll: () => [], createElement: element, createElementNS: (_, tag) => element(tag), addEventListener() {}, dispatchEvent() {}, documentElement: element(), body: element()},
  };
  const before = Object.keys(stubs).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(stubs)) Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => { for (const [name, old] of before) { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; } });
  const {stateLine} = await import('../../../renderer/state-line.js');
  const drawn = tone => stateLine(true, versionWords('0.9.786', 'update'), false, '', tone);
  assert.deepEqual(['', 'warn', 'info'].map(tone => drawn(tone).className), ['service-state is-on', 'service-state is-warn', 'service-state is-info']);
  const picture = tone => JSON.stringify(drawn(tone).children[0]);
  assert.equal(new Set(['', 'warn', 'info'].map(picture)).size, 3, 'each has its own icon');
});

test('every place that draws a service\'s state hands its tone on', () => {
  const settings = read('pages/settings.js');
  const services = [...settings.matchAll(/stateLine\([^;]*?(?:service\.id|\.extension)[^;]*;/g)].map(match => match[0]);
  assert.equal(services.length, 3, 'the Connections row, Overview and Diagnostics');
  for (const call of services) assert.match(call, /tone/, call);
  assert.match(read('pages/extension-setup.js'), /stateLine\([^;]*standingTone\(state\)\)/, 'the extension\'s own card');
});
