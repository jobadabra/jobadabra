// Profile → About you, the answers page's part (pages/application-answers.js; one tab with Your details since 23 Dec 2026, owner: "Yes, build it (Recommended)"; before: "What we learned about you"): the drawer's questions
// are lines to check, the answered lines sit under their topic; the page's intro is never an answer; a line opens in place ("Answer as" under Advanced options).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pageBar, pressSave} from '../../page-bar.js';
import {answered, knownCard, lineOf, lines, settle, viewButton} from '../../known-page.js';
import {install} from '../../tiny-dom.js';

const body = install();
const ANSWERS = [
  {id: 'n1', type: 'paragraph', text: 'Standard answers for job application forms. The application kit reads this page.'},
  {id: 'n2', type: 'paragraph', text: 'Fields marked ❓ to confirm are blanks or guesses: replace them.'},
  {id: 'h1', type: 'heading_2', text: 'Eligibility'},
  {id: 'e1', type: 'bulleted_list_item', text: 'Authorised to work in Switzerland?: Yes, B permit'},
  {id: 'e2', type: 'bulleted_list_item', text: 'Will you need sponsorship?: ❓'},
  {id: 'h2', type: 'heading_2', text: 'Availability and pay'},
  {id: 'a0', type: 'paragraph', text: 'Use the expectation from Your details when a form asks.'},
  {id: 'a1', type: 'bulleted_list_item', text: 'Notice period: 1 month'},
];

const LEARNED = [{key: 'q1', question: 'Will you need sponsorship?', company: 'Acme Robotics', format: {kind: 'yes_no', control: 'yes_no', options: ['Yes', 'No']}}];
async function open(sent = [], notLearned = [], {learned = LEARNED, answers = ANSWERS} = {}) {
  globalThis.localStorage = {getItem: () => null, setItem: () => {}};
  globalThis.window.pilot = new Proxy({textOutline: async name => ({ok: true, items: name === 'answers' ? answers : [], store: 'sqlite', link: null}),
    openQuestions: async () => ({details: [], learned, letter: null, hidden: [], consent: 0, notLearned}),
    textEdit: async (name, changes) => { sent.push([name, changes]); return {ok: true, items: ANSWERS}; }}, {get: (all, key) => all[key] || (() => null)});
  const node = knownCard();
  body.replaceChildren(node, ...['questions', 'questions-count', 'questions-details', 'questions-error', 'questions-retry', 'questions-review'].map(id => Object.assign(globalThis.document.createElement('div'), {id})));
  await (await import('../../../renderer/pages/application-answers.js')).loadApplicationAnswers();
  await new Promise(resolve => setTimeout(resolve, 20));   // the drawer's own read (jobs-questions.js), then the redraw it triggers
  return node;
}
const titles = node => answered(node).map(line => line.label);
const counts = node => ['all', 'check', 'guess', 'confirmed'].map(key => viewButton(node, key).textContent);
const reread = async () => { await (await import('../../../renderer/pages/jobs-questions.js')).loadQuestions({force: true}); await settle(); };

test('All: one list by topic, the four views with their counts, notes as small text, no page intro, no site rules, no ❓', async () => {
  const node = await open();
  assert.deepEqual(counts(node), ['All 3', 'To check 1', 'Our guess', 'Confirmed 2']);
  const topicOf = words => lineOf(node, words).node.closest('[data-known-topic]').dataset.knownTopic;
  assert.equal(topicOf(/Authorised/), 'work', 'a heading that says the same as a topic is that topic');
  assert.equal(topicOf(/Notice period/), 'pay');
  assert.deepEqual(answered(node).map(line => line.state), ['Confirmed', 'Confirmed'], 'the question to answer is on the card above the list');
  assert.doesNotMatch(node.textContent, /application kit reads this page/, 'the page\'s own intro is for its reader in Notion, not for this list');
  assert.match(node.querySelector('.qa-note').textContent, /Use the expectation from Your details/);
  assert.doesNotMatch(node.textContent, /Saved answers|Website-specific|Add rule|❓/);
});

test('Confirmed shows only set answers; To check shows the drawer\'s questions; a data refresh keeps the view', async () => {
  let node = await open();
  viewButton(node, 'confirmed').click();
  assert.deepEqual(titles(node), ['Authorised to work in Switzerland?', 'Notice period']);
  viewButton(node, 'check').click();
  assert.deepEqual(titles(node), ['Will you need sponsorship?']);
  node = await open();
  assert.ok(viewButton(node, 'check').classList.contains('is-active'));
  viewButton(node, 'all').click();   // explicitly reset the next scenario's starting view
});

test('a line opens in place: Your answer, Answer as under Advanced options; the save bar counts the change', async () => {
  const sent = [], node = await open(sent), body = node.querySelector('#answers-body');
  lineOf(node, /Notice period/).node.children[4].click();
  assert.equal(lineOf(node, /Notice period/).action, 'Close');
  const edit = node.querySelector('.qa-edit');
  assert.match(edit.textContent, /Your answer/);
  assert.ok(edit.querySelector('details.qa-advanced select'), 'Answer as is under Advanced options');
  const field = edit.querySelector('input');
  field.value = '2 months';
  field.dispatch('input');
  assert.match((await pageBar(body)).querySelector('.save-bar-title').textContent, /^1 unsaved change in About you/);
  assert.equal((await pageBar(body)).querySelector('button.secondary').textContent, 'Discard all');
  await pressSave(body);
  assert.deepEqual(sent.map(([name, changes]) => [name, changes[0].id]), [['answers', 'a1']]);
});

test('our guess: Confirm writes it without its mark, a press on the line opens it to correct', async () => {
  const sent = [], node = await open(sent, [], {answers: [...ANSWERS, {id: 'g1', type: 'bulleted_list_item', text: 'Preferred industries: Developer tools (guess)'}]}), body = node.querySelector('#answers-body');
  await reread();
  const guess = () => lineOf(node, /Preferred industries/);
  assert.deepEqual([guess().value, guess().state, guess().action], ['Developer tools', 'Our guess', 'Confirm']);
  guess().node.click();
  assert.ok(node.querySelector('.qa-edit'), 'the line opens');
  assert.equal(sent.length, 0);
  guess().node.children[4].click();
  assert.equal(node.querySelectorAll('.qa-edit').length, 0, 'closed again');
  guess().node.children[4].click();
  await pressSave(body);
  assert.deepEqual(sent[0][1].map(change => change.value), ['Preferred industries: Developer tools']);
});

// Spec AC2 (28 Oct 2026; mac-27 on the first preview: eligibility and notice showed as Confirmed): a saved line the AI judged a Your details fact (or one
// job's, or consent) is no learning: the read names it in notLearned (lib/question-lists.js) and the list leaves it out, its line kept on the page.
test('a saved line the AI judged a Your details fact is not listed, nor counted', async () => {
  const node = await open([], ['Authorised to work in Switzerland?', 'Notice period']);
  await reread();
  assert.deepEqual(titles(node), []);
  assert.deepEqual(counts(node), ['All 1', 'To check 1', 'Our guess', 'Confirmed']);
});

// Why (owner's screen, 23 Dec 2026): "Missing answer" stood beside a Review button with nothing to review, so the button now names what it does (Answer, Check, Choose); and "CV file" was listed as something learned.
test('a question with nothing saved says Answer, one with an answer to check says Check, two answers say Choose', async () => {
  const of = (kind, question, more = {}) => ({key: question, question, format: {kind: 'text', control: 'text', options: []}, details: {kind}, ...more});
  const node = await open([], [], {learned: [of('open', 'Main language?'), of('missing', 'Notice?'), of('contact', 'Phone?'), of('conflict', 'Office days?', {format: {kind: 'single', control: 'single', options: ['2', '3']}, value: '2'}), of('taught', 'Team size?', {proposal: '5'})]});
  await reread();
  viewButton(node, 'check').click();
  assert.deepEqual(lines(node).map(line => [line.label, line.value, line.action]).sort(), [['Main language?', 'Not set', 'Answer'], ['Notice?', 'Not set', 'Answer'], ['Office days?', '2 / 3', 'Choose'], ['Phone?', 'Not set', 'Answer'], ['Team size?', '5', 'Check']]);
  viewButton(node, 'all').click();
});

test('the CV file is no answer: not listed and not counted', async () => {
  const node = await open([], [], {answers: [...ANSWERS, {id: 'a2', type: 'bulleted_list_item', text: 'CV file: uploaded from the Profile'}]});
  await reread();
  assert.ok(!titles(node).includes('CV file'));
  assert.equal(viewButton(node, 'confirmed').textContent, 'Confirmed 2');
});

test('a page that opens with its title: its explanation is no answer, an answer line up there still is', async () => {
  const node = await open([], [], {answers: [{id: 't', type: 'heading_1', text: 'Standard answers'}, {id: 'p', type: 'paragraph', text: 'Fields to confirm are guesses: replace them.'}, {id: 'b', type: 'bulleted_list_item', text: 'Driving licence: B'}, ...ANSWERS.slice(2)]});
  await reread();
  assert.ok(titles(node).includes('Driving licence') && !/replace them/.test(node.textContent), node.textContent.slice(0, 300));
});
