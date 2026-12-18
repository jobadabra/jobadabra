// An owned field shortcut opens the existing live preview through the real renderer over fictional IPC.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc), focused = [], scrolled = [];
const element = Object.getPrototypeOf(doc.createElement('div'));
element.focus = function (options) { focused.push({name: this.className, options}); };
element.scrollIntoView = function (options) { scrolled.push({name: this.className, options}); };
doc.getElementById = id => {
  const old = find(id);
  if (old) return old;
  const node = doc.createElement('div');
  node.id = id;
  doc.body.append(node);
  return node;
};
const calls = [];
let focusResult = {taken: true, went: 'live', found: true};
globalThis.window.pilot = new Proxy({
  state: async () => ({settings: {}}),
  reviewFocus: async (id, label) => { calls.push(['focus', id, label]); return focusResult; },
  liveOpen: async id => { calls.push(['open', id]); return {ok: true}; },
  livePage: async () => ({open: true}),
  sessionReopen: async () => assert.fail('a held form must never be reopened in Chrome'),
}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive, liveEvent} = await import('../../../renderer/pages/session-live.js');
const {showInForm} = await import('../../../renderer/pages/session-needs.js');
const item = {id: 'held', kind: 'form', url: 'https://jobs.example.test/held', company: 'Northwind', background: {mode: 'fill', state: 'needs_user_handoff'}};

test('Open in form shows the held view and focuses its screen without opening or reloading a tab', async t => {
  t.after(closeLive);
  renderLive(item, {});
  assert.equal(doc.querySelector('.live-view').classList.contains('is-watching'), false);

  await showInForm(item, 'Work location');
  await showInForm(item, 'Team location');
  assert.deepEqual(calls, [['focus', 'held', 'Work location'], ['open', 'held'], ['focus', 'held', 'Team location']]);
  assert.equal(doc.querySelector('.live-view').classList.contains('is-watching'), true);
  assert.deepEqual(focused.at(-1), {name: 'live-screen', options: {preventScroll: true}});
  assert.deepEqual(scrolled.at(-1).options, {block: 'nearest', inline: 'nearest'});
});

test('Show it opens and expands the preview without a second Watch live press', async t => {
  t.after(closeLive);
  calls.length = 0;
  renderLive(item, {});
  liveEvent({session: item.id, message: {kind: 'needs', fields: 2, filled: 1, left: [{label: 'Work location', x: 0, y: 0, w: 1, h: 1}]}});
  const show = [...doc.getElementById('ss-actions').querySelectorAll('button')].find(button => button.textContent === 'Show it');
  assert.ok(show);
  show.click();
  await Promise.resolve();
  const preview = doc.querySelector('.live-view');
  assert.equal(preview.classList.contains('is-watching'), true);
  assert.equal(preview.classList.contains('is-expanded'), true);
  assert.deepEqual(calls, [['open', 'held']]);
});

test('an unavailable held tab gives a specific message without opening another form', async t => {
  calls.length = 0;
  focusResult = {taken: false, went: 'live', unavailable: true};
  t.after(() => { focusResult = {taken: true, went: 'live', found: true}; });
  await showInForm(item, 'Work location');
  assert.deepEqual(calls, [['focus', 'held', 'Work location']]);
  assert.match(doc.getElementById('toasts').textContent, /Form tab not found/);
});
