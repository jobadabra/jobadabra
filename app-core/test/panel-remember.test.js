// The panel's Remember switch for what you typed (extension/panel-learn.js): on by default, off where the app's verdict says the question is one employer's,
// the person's own switch wins, and Submit sends each answer with it. A tiny fake DOM: the panel is a content script with no imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = ['i18n-format.js','panel-i18n.js','panel-learn.js'].map(file => fs.readFileSync(new URL('../../extension/'+file, import.meta.url), 'utf8')).join('\n');
const element = tag => ({tag, children: [], listeners: {}, hidden: false, append(...nodes) { this.children.push(...nodes); }, replaceChildren(...nodes) { this.children = nodes; },
  addEventListener(type, fn) { this.listeners[type] = fn; }});

function setup(defaultsReply) {
  const listeners = {}, sent = [];
  const document = {addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }, createElement: element, querySelectorAll: () => [], querySelector: () => null, title: '', documentElement: {dataset: {}, driving: false, hasAttribute(name) { return name === 'data-jobadabra-driving' && this.driving; }}, body: {}};
  const pageListeners = [], window = {addEventListener: (kind, fn) => pageListeners.push([kind, fn])};
  new Function('window', 'document', 'location', 'Element', SOURCE)(window, document, {href: 'https://acme.test/apply'}, class {});
  const box = element('div'), list = element('div');
  let reply = () => ({ok: true});
  const send = async message => { sent.push(message); return message.type === 'rememberDefaults' ? defaultsReply : reply(); };
  const field = (label, value) => ({isConnected: true, disabled: false, type: 'text', tagName: 'INPUT', value, labels: [], matches: () => true, _label: label});
  const learn = window.__jobadabraPanelLearn.start({send, alive: () => true, mine: {box, list},
    form: {fields: () => [], question: el => el._label, visible: () => true, clean: text => String(text).trim()}});
  const type = el => (listeners.input || []).forEach(fn => fn({isTrusted: true, target: el}));
  const changed = el => (listeners.change || []).forEach(fn => fn({isTrusted: true, target: el})), leave = () => pageListeners.filter(([kind]) => kind === 'pagehide').forEach(([, fn]) => fn());
  const answerWith = next => { reply = next; };
  return {answerWith, learn, box, list, sent, field, type, changed, leave, listeners, root: document.documentElement};
}

test('typed answers are listed with Remember on; the app\'s one-employer verdict starts it off; the person\'s switch wins; Submit sends it', async () => {
  const {learn, box, list, sent, field, type, listeners} = setup({remember: {'Notice period': true, 'Why Northwind?': false}});
  type(field('Notice period', '1 month')); type(field('Why Northwind?', 'The mission'));
  learn.showMine();
  await new Promise(resolve => setTimeout(resolve, 0));
  const asked = sent.find(message => message.type === 'rememberDefaults');
  assert.deepEqual(asked.labels, ['Notice period', 'Why Northwind?'], 'the app is asked once per question');
  learn.showMine();
  const switches = () => list.children.map(row => row.children[1].children[0]);
  assert.equal(box.hidden, false);
  assert.deepEqual(switches().map(input => input.checked), [true, false]);
  switches()[0].listeners.change.call(null); // unchanged value: no throw
  const first = switches()[0]; first.checked = false; first.listeners.change();
  learn.showMine();
  assert.deepEqual(switches().map(input => input.checked), [false, false], 'the person\'s own choice is kept across redraws');
  listeners.submit.forEach(fn => fn({isTrusted: true}));
  const learned = sent.find(message => message.type === 'learned');
  assert.deepEqual(learned.items.map(item => [item.label, item.remember]), [['Notice period', false], ['Why Northwind?', false]]);
});

test('a question the app has not judged stays on', () => {
  const {learn, list, field, type} = setup({});
  type(field('Driving licence', 'B'));
  learn.showMine();
  assert.equal(list.children[0].children[1].children[0].checked, true);
});

test('what our own fill typed through the real keyboard is not what the person answered; what they type after it is', () => {
  const {learn, list, field, type, root} = setup({}), town = field('Town', 'Lisbon'), notice = field('Notice period', '1 month');
  const labels = () => { learn.showMine(); return list.children.map(row => row.children[0].children[0].textContent); };
  type(notice);
  root.driving = true; type(town); type(notice); root.driving = false;
  assert.deepEqual(labels(), [], 'typed by the fill, also over their own words');
  type(town);
  assert.deepEqual(labels(), ['Town']);
});

// Why (A334, owner, 24 Dec 2026: "I answered this questions so many times"): only the person's own Submit press sent what they had answered.
test('a page that goes away unsent sends what the person answered, once; a cleared field, a half-typed one and our own fill teach nothing more', () => {
  const page = setup({}), {sent, field, type, leave} = page, learned = () => sent.filter(message => message.type === 'learned').map(message => message.items.map(item => `${item.label}: ${item.value}`));
  const years = field('Years with Linux', 'T'), town = field('Town', 'Lisbon'), gone = field('Editor', 'Vim');
  type(years); years.value = 'Ten'; type(years);
  assert.deepEqual(learned(), [], 'never while they type');
  type(town); town.value = ''; type(town);
  leave();
  assert.deepEqual(learned(), [['Years with Linux: Ten']], 'the value at the end');
  leave();
  assert.equal(learned().length, 1, 'the same answers are sent once');
  type(gone); page.changed(gone); gone.isConnected = false;   // the form swapped its step in place
  leave();
  assert.deepEqual(learned()[1], ['Years with Linux: Ten', 'Editor: Vim']);
  page.root.driving = true; type(years); page.root.driving = false; page.changed(years);
  leave();
  assert.deepEqual(learned()[2], ['Editor: Vim'], 'typed over by our own fill: ours');
});

test('answers the app did not take are sent again at the next moment; taken ones are not (review of #5426)', async () => {
  const page = setup({}), {sent, field, type, leave} = page, tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const count = () => sent.filter(message => message.type === 'learned').length;
  page.answerWith(() => { throw new Error('the worker is asleep'); });
  type(field('Town', 'Lisbon')); leave(); await tick();
  page.answerWith(() => ({ok: false})); leave(); await tick();
  page.answerWith(() => ({ok: true})); leave(); await tick(); leave(); await tick();
  assert.equal(count(), 3, 'failed, refused, taken');
});
