// Profile → About you, one tab in the place of Your details and What we learned (owner, 23 Dec 2026): no confirmed answer is lost, repeated or changed by joining them. The page has every kind of
// line an answers page holds; each is on screen once, and no press that only looks (views, search, Show all, opening and closing a line) saves anything.
// The same in the real window with Your details' own editors: integration/app/about-you-keeps-answers.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {knownCard, lines, settle, viewButton} from '../../known-page.js';
import {install} from '../../tiny-dom.js';

const body = install();
const line = (id, text) => ({id, type: 'bulleted_list_item', text});
const ITEMS = [{id: 'h1', type: 'heading_2', text: 'Eligibility'}, line('a1', 'Authorised to work in Switzerland?: Yes, B permit'),
  {id: 'h2', type: 'heading_2', text: 'Common questions'}, line('b1', 'Driving licence: Yes, category B'), line('b2', 'Highest degree: Master of Science'), line('b3', 'Do you smoke?: No'), line('b4', 'Largest team led: 7 people'),
  {id: 'h3', type: 'heading_2', text: 'My own heading'}, line('c1', 'Preferred industries: Developer tools (guess)'), line('c2', 'Weekend work: Sometimes (new)')];
const WAITING = {key: 'q1', question: 'Weekend work', company: 'Acme Robotics', format: {kind: 'text', control: 'text', options: []}, details: {kind: 'taught'}, proposal: 'Sometimes'};
const wrote = [];
globalThis.localStorage = {getItem: () => null, setItem: () => {}};
const reads = {textOutline: async () => ({ok: true, items: ITEMS, store: 'sqlite', link: null}), openQuestions: async () => ({details: [], learned: [WAITING], letter: null, hidden: [], consent: 0}),
  answeredShare: async () => ({forms: 12, known: 214, guessed: 15, left: 20})};
globalThis.window.pilot = new Proxy(reads, {get: (all, key) => all[key] || (async (...args) => { if (/edit|save|answer|undo|remember|dismiss/i.test(String(key))) wrote.push([key, args]); return null; })});
const card = knownCard(), share = Object.assign(globalThis.document.createElement('div'), {id: 'setting-share'});
body.append(share, card, ...['questions', 'questions-count', 'questions-details', 'questions-error', 'questions-retry', 'questions-review'].map(id => Object.assign(globalThis.document.createElement('div'), {id})));
const {loadApplicationAnswers} = await import('../../../renderer/pages/application-answers.js');
const {openKnown} = await import('../../../renderer/pages/known-about-you.js');
openKnown();
await loadApplicationAnswers();
await settle();
const showAll = () => [...card.querySelectorAll('[data-known-all]')].filter(button => !button.hidden && button.textContent === 'Show all').forEach(button => (button.onclick ? button.onclick() : button.click()));
const pairs = () => lines(card).filter(each => each.value !== 'Not set').map(each => `${each.label} = ${each.value} (${each.state})`).sort();
const EVERY = ['Authorised to work in Switzerland? = Yes, B permit (Confirmed)', 'Do you smoke? = No (Confirmed)', 'Driving licence = Yes, category B (Confirmed)', 'Highest degree = Master of Science (Confirmed)',
  'Largest team led = 7 people (Confirmed)', 'Preferred industries = Developer tools (Our guess)', 'Weekend work = Sometimes (To check)'];

test('every saved answer is on the tab once, with its words and its state', () => {
  assert.ok(pairs().length < EVERY.length, 'a long topic is short at first (positive control)');
  showAll();
  assert.deepEqual(pairs(), EVERY);
});

test('looking changes nothing: views, search, opening and closing a line, and a new read', async () => {
  for (const view of ['check', 'guess', 'confirmed', 'all']) viewButton(card, view).click();
  const search = card.querySelector('#known-search') || globalThis.document.getElementById('known-search');
  search.value = 'degree'; search.dispatch('input');
  assert.deepEqual(pairs(), ['Highest degree = Master of Science (Confirmed)']);
  search.value = ''; search.dispatch('input');
  const degree = () => lines(card).find(each => each.label === 'Highest degree').node.children[4];
  degree().click();
  assert.equal(card.querySelectorAll('.qa-edit').length, 1, 'it opened (positive control)');
  degree().click();
  await loadApplicationAnswers();
  await settle();
  assert.deepEqual(pairs(), EVERY);
  assert.deepEqual(wrote, [], 'nothing was written');
});

test('the ring says what they told us, with guesses and what was left apart', () => {
  assert.match(share.textContent, /86%/);
  for (const part of [/214/, /15/, /20/]) assert.match(share.textContent, part);
});
