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
Object.defineProperty(element, 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}`; }});   // drawActions compares the buttons by their markup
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
const stored = {}, logged = [];
let reply = {ok: true, written: []};
globalThis.window.pilot = new Proxy({
  state: async () => ({settings: {}}),
  livePage: async id => ({open: id.startsWith('open')}),   // 'open…': its page is held; any other: the page is gone
  sessionDrafts: async id => ({drafts: {...stored[id]}}),
  sessionDraft: async (id, label, value, why) => { logged.push([id, label, why]); stored[id] ||= {}; if (value === null) delete stored[id][label]; else stored[id][label] = value; return {ok: true}; },
  sessionAnswerHeld: async () => reply,
  keepAnswer: async () => ({ok: true, saved: false}),
}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');

// A closed form (nothing is written into a page) and an open one, both with made-up questions.
const YES_NO = [{label: 'Do you need a visa?', options: ['Yes', 'No']}];
const several = [{label: 'Languages', key: 'lang', type: 'checkbox', multiple: true, pickable: true, options: ['English', 'French', 'German']}];
const closed = id => ({id, kind: 'form', url: `https://jobs.example.test/${id}`, company: 'Northwind',
  background: {mode: 'fill', state: 'needs_user_handoff', reason: id.startsWith('open') ? 'incomplete_or_uncertain' : 'no_progress', kept: true, pending: ['Do you need a visa?', 'City', 'Languages'], choices: YES_NO, asks: several}});
const settle = async () => { for (let n = 0; n < 6; n++) await new Promise(resolve => setImmediate(resolve)); };
const row = label => [...doc.getElementById('ss-question').querySelectorAll('li')].find(one => one.textContent.includes(label));
const press = (label, words) => [...row(label).querySelectorAll('button')].find(one => one.textContent === words);
const pressed = label => [...row(label).querySelectorAll('button')].filter(one => one.getAttribute('aria-pressed') === 'true').map(one => one.textContent);
const open = async item => { renderLive(item, {}); await settle(); };

test('a pick on a closed form is kept at once, and shows again after another session is opened', async t => {
  t.after(closeLive);
  await open(closed('one'));
  press('Do you need a visa?', 'No').click();
  await settle();
  assert.equal(stored.one['Do you need a visa?'], 'No');
  await open(closed('two'));
  assert.deepEqual(pressed('Do you need a visa?'), []);
  await open(closed('one'));
  assert.deepEqual(pressed('Do you need a visa?'), ['No']);
});

test('several picks not yet used are kept too', async t => {
  t.after(closeLive);
  await open(closed('open-one'));
  press('Languages', 'French').click();
  press('Languages', 'German').click();
  await settle();
  await open(closed('open-two'));
  assert.deepEqual(pressed('Languages'), []);
  await open(closed('open-one'));
  assert.deepEqual(pressed('Languages'), ['French', 'German']);
});

test('after a restart the drawer shows what was kept on disk, and a cleared answer stays cleared', async t => {
  t.after(closeLive);
  closeLive();
  stored.three = {'Do you need a visa?': 'Yes', City: 'Berlin'};
  await open(closed('three'));
  assert.deepEqual(pressed('Do you need a visa?'), ['Yes']);
  const input = row('City').querySelector('.ss-ask-input');
  assert.equal(input.value, 'Berlin');
  input.value = '';
  input.dispatch('input', {target: input});
  await settle();
  assert.equal(stored.three.City, '');
});

test('answers Continue has saved are no longer drafts', async t => {
  t.after(closeLive);
  await open(closed('done'));
  press('Do you need a visa?', 'No').click();
  // Why-changed: Continue was there with City still empty — owner, 22 Dec 2026, asked with choices: "Answer, then Continue" (A140).
  const city = row('City').querySelector('.ss-ask-input');
  city.value = 'Berlin';
  city.dispatch('input', {target: city});
  await settle();
  const on = [...doc.getElementById('ss-actions').querySelectorAll('button')].find(one => one.textContent === 'Continue');
  on.dispatch('click', {currentTarget: on});
  await settle();
  assert.deepEqual(stored.done, {});
});

test('drafts arriving later leave the focus in the box the person is in', async t => {
  t.after(() => { closeLive(); globalThis.window.pilot.sessionDrafts = async id => ({drafts: {...stored[id]}}); });
  let arrive;
  globalThis.window.pilot.sessionDrafts = () => new Promise(resolve => { arrive = resolve; });
  renderLive(closed('late'), {});
  await settle();
  const first = row('City').querySelector('.ss-ask-input'), focused = [];
  doc.activeElement = first;
  const proto = Object.getPrototypeOf(first);
  proto.focus = function () { focused.push(this); doc.activeElement = this; };
  arrive({drafts: {'Do you need a visa?': 'No'}});
  await settle();
  const now = row('City').querySelector('.ss-ask-input');
  assert.notEqual(now, first, 'the list was drawn again');
  assert.equal(focused.at(-1), now, 'and the box the person was in has the focus again');
  delete proto.focus;
});

// Owner, 22 Dec 2026, asked with choices: "Answer, then Continue", the same in the row and the drawer (A140: the row said Answer, the drawer Continue).
test('A140: a closed form\'s button is Answer until its last box is filled, then Continue, and its row says the same', async t => {
  t.after(closeLive);
  const {stepAt} = await import('../../../renderer/pages/session-step.js'), {buttonOf} = await import('../../../renderer/next-step.js');
  const item = closed('gone-a140'), title = () => doc.getElementById('ss-next-title').textContent, main = () => [...doc.getElementById('ss-actions').querySelectorAll('button')].map(one => one.textContent);
  item.background.reason = 'app_closed';
  await open(item);
  assert.deepEqual([main(), buttonOf(stepAt(item, 'needs'))], [['Answer'], 'Answer']);
  assert.deepEqual([title(), stepAt(item, 'needs')[1].count + 1], ['The form closed · 3 left', 3]);
  press('Do you need a visa?', 'No').click();
  await settle();
  assert.deepEqual([main(), stepAt(item, 'needs')[1].question], [['Answer'], 'City'], 'the one still open');
  assert.deepEqual([title(), stepAt(item, 'needs')[1].count + 1], ['The form closed · 2 left', 2], 'one number, on the row and in the drawer');
  const box = row('City').querySelector('.ss-ask-input');
  box.value = 'Berlin';
  box.dispatch('input', {target: box});
  await settle();
  assert.deepEqual([main(), buttonOf(stepAt(item, 'needs'))], [['Continue'], 'Continue'], 'Languages is taken on the page, once it is open again');
  box.value = '';
  box.dispatch('input', {target: box});
  await settle();
  assert.deepEqual([main(), buttonOf(stepAt(item, 'needs'))], [['Answer'], 'Answer'], 'cleared again');
});
