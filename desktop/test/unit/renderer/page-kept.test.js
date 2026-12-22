// A210 (owner, 22 Dec 2026: "refreshing/restarting in Applying screen doesn't rememember/keep the same tab", extended to every page and to a restart): the page and tab a person was on
// come back after a refresh, an update or a quit (only localStorage outlives a quit). A clicked notification wins, an unknown or empty kept name gives today's default. Fictional, no browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const {document} = globalThis;
const interval = globalThis.setInterval;
globalThis.setInterval = (...args) => interval(...args).unref();   // an imported page's own clock never holds the test open
const store = map => ({getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value))});
const disk = new Map(), window = new Map();   // localStorage lives on disk; sessionStorage goes with the window
globalThis.localStorage = store(disk);
globalThis.sessionStorage = store(window);
const node = (tag, dataset, id, className = '') => { const item = document.createElement(tag); Object.assign(item.dataset, dataset); if (id) item.id = id; item.className = className; body.append(item); return item; };
for (const name of ['sessions', 'reports', 'focus', 'jobs', 'settings']) node('div', {view: name}, '', 'view');
node('div', {settingsPage: 'connections'});
const strategy = node('div', {}, '', 'strategy-tabs');
for (const id of ['strategy-yours', 'strategy-scoring']) { const tab = document.createElement('button'); tab.dataset.tab = id; strategy.append(tab); node('div', {}, id); }
globalThis.window.pilot = new Proxy({state: async () => ({settings: {}})}, {get: (all, key) => all[key] || (() => null)});
const {kept, keptOne, remembered, restoreView} = await import('../../../renderer/view-memory.js');

const restored = (options = {}) => { const visits = []; restoreView({document, fallback: 'focus', openView: name => visits.push(name), settingsPage: name => visits.push(name), ...options}); return visits; };

test('A210: after a quit the app opens the page and the Settings section it was on', () => {
  kept('view', 'settings'); kept('settings-page', 'connections'); window.clear();
  assert.deepEqual(restored(), ['settings', 'connections']);
});

test('A210: after a refresh and after a quit the same tabs come back', async () => {
  kept('interviews-tab', 'calendar'); kept('reports-tab', 'funnel'); window.clear();
  const {showIvTab} = await import('../../../renderer/pages/interview-tabs.js');
  const {showTab} = await import('../../../renderer/pages/strategy-state.js');
  showTab('strategy-scoring');
  assert.equal(keptOne('strategy-tab', ['strategy-yours', 'strategy-scoring']), 'strategy-scoring');
  assert.equal(keptOne('reports-tab', ['weekly', 'funnel']), 'funnel');
  showIvTab('recordings');
  assert.equal(disk.get('jobadabra.interviews-tab'), 'recordings');
});

test('A210: a clicked notification wins over the kept page', () => {
  kept('view', 'reports');
  assert.deepEqual(restored({taken: () => true}), []);
});

test('A210: an unknown page or tab name, or none, opens today’s default', () => {
  for (const value of ['removed-page', '"]odd[', '']) { kept('view', value); assert.deepEqual(restored(), ['focus']); }
  disk.clear();
  assert.deepEqual(restored(), ['focus']);
  kept('reports-tab', 'gone');
  assert.equal(keptOne('reports-tab', ['weekly']), null);
});

test('A210: what names a job or a session stays with the window, never on disk', () => {
  remembered('session', 'fictional-session-1');
  assert.equal([...disk.values()].includes('fictional-session-1'), false);
});
