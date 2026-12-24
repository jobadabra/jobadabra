// Profile → What we learned (pages/application-answers.js; owner, 28 Oct 2026: "What we learned about you", no Saved answers box; 17 Oct 2026 mockup: "too
// overwhelming/crowded… Make it look like this"): All · New (n) · Confirmed (n) over ONE list; New rows are What we learned's drawer, Confirmed rows the
// answered lines with a header per section; the page's intro never as answers; a row opens in place ("Editing", "Answer as" under Advanced options).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pageBar, pressSave} from '../../page-bar.js';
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
  const node = globalThis.document.createElement('div');
  node.id = 'answers-body';
  body.replaceChildren(node, ...['questions', 'questions-count', 'questions-details', 'questions-error', 'questions-retry', 'questions-review'].map(id => Object.assign(globalThis.document.createElement('div'), {id})));
  await (await import('../../../renderer/pages/application-answers.js')).loadApplicationAnswers();
  await new Promise(resolve => setTimeout(resolve, 20));   // the drawer's own read (jobs-questions.js), then the redraw it triggers
  return node;
}
const press = (row, name) => row.querySelectorAll('button').find(button => button.textContent === name).click();
const view = (node, key) => node.querySelectorAll('.segmented button').find(button => button.dataset.view === key);
const rowTitles = node => node.querySelectorAll('.qa-learned .qa-row').map(row => row.querySelector('b').textContent);

test('All: what to check first, then the saved answers, notes as small text, no page intro, no site rules', async () => {
  const node = await open();
  assert.deepEqual(node.querySelectorAll('.segmented button').map(button => button.textContent), ['All 3', 'To check 1', 'Confirmed 2']);
  assert.deepEqual(node.querySelectorAll('.qa-head').map(head => head.textContent), ['To check', 'What you told us through applying']);
  assert.deepEqual(rowTitles(node), ['Will you need sponsorship?', 'Authorised to work in Switzerland?', 'Notice period']);
  assert.deepEqual(node.querySelectorAll('.qa-learned .qa-row .ui-pill').map(chip => chip.textContent).filter(text => /question|Confirmed/.test(text)), ['One question', 'Confirmed', 'Confirmed']);
  assert.doesNotMatch(node.textContent, /application kit reads this page/, 'the page\'s own intro is for its reader in Notion, not for this list');
  assert.match(node.querySelector('.qa-note').textContent, /Use the expectation from Your details/);
  assert.doesNotMatch(node.textContent, /Website-specific|Add rule/);
  assert.ok(!node.textContent.includes('❓'));
});

test('Confirmed shows only set answers; To check shows the drawer\'s rows; data refresh retains New', async () => {
  let node = await open();
  view(node, 'confirmed').listeners.click[0]();
  assert.deepEqual(rowTitles(node), ['Authorised to work in Switzerland?', 'Notice period']);
  view(node, 'new').listeners.click[0]();
  assert.deepEqual(rowTitles(node), ['Will you need sponsorship?']);
  node = await open();
  assert.ok(view(node, 'new').classList.contains('is-active'));
  view(node, 'all').click();   // explicitly reset the next scenario's starting view
});

test('a row opens in place: "Editing", Your answer, Answer as under Advanced options; the save bar counts the change', async () => {
  const sent = [];
  const node = await open(sent);
  const row = node.querySelectorAll('.qa-learned .qa-row').find(each => /Notice period/.test(each.textContent));
  press(row, 'Change');
  const opened = node.querySelectorAll('.qa-learned .qa-row').find(each => /Notice period/.test(each.textContent));
  assert.match(opened.textContent, /Editing/);
  const edit = node.querySelector('.qa-edit');
  assert.match(edit.textContent, /Your answer/);
  assert.ok(edit.querySelector('details.qa-advanced select'), 'Answer as is under Advanced options');
  const field = edit.querySelector('input');
  field.value = '2 months';
  field.dispatch('input');
  assert.match((await pageBar(node)).querySelector('.save-bar-title').textContent, /^1 unsaved change in What we learned/);
  assert.equal((await pageBar(node)).querySelector('button.secondary').textContent, 'Discard all');
  await pressSave(node);
  assert.deepEqual(sent.map(([name, changes]) => [name, changes[0].id]), [['answers', 'a1']]);
});

// Spec AC2 (28 Oct 2026): a saved line the AI judged a Your details fact, one job's or a consent is no learning. Why-changed: it was left out of the tab and showed nowhere — the owner was told on
// 24 Dec 2026 that nothing they saved is lost while the clean-up list waits, so it is in the folded list, counted apart, and can be changed there.
test('a saved line that is no learning is folded under Other saved answers, never left out', async () => {
  const node = await open([], ['Authorised to work in Switzerland?', 'Notice period']);
  await (await import('../../../renderer/pages/jobs-questions.js')).loadQuestions({force: true});   // the tab asked once already (an earlier test): a fresh read, as a save does
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(node.querySelectorAll('.segmented button').map(button => button.textContent), ['All 1', 'To check 1', 'Confirmed']);
  const fold = node.querySelector('.qa-other');
  assert.ok(!fold.open, 'folded');
  assert.deepEqual(fold.querySelectorAll('.qa-row').map(row => row.querySelector('b').textContent), ['Authorised to work in Switzerland?', 'Notice period']);
  press(fold.querySelectorAll('.qa-row')[1], 'Change');
  assert.ok(node.querySelector('.qa-other .qa-edit input'), 'it is changed right there');
  const {searchAnswers} = await import('../../../renderer/pages/application-answers.js');
  searchAnswers('notice period');
  await (await import('../../../renderer/pages/jobs-questions.js')).loadQuestions({force: true});   // a redraw with the search on
  assert.ok(node.querySelector('.qa-other').open, 'a search opens the list its match is in');
  assert.equal(node.querySelectorAll('.qa-empty').length, 0, 'and never says nothing was found beside the match');
  searchAnswers('');
});

// Why (owner's screen, 23 Dec 2026): "Missing answer" stood beside a Review button with nothing to review, and "CV file" was listed as something learned.
const reread = async () => { await (await import('../../../renderer/pages/jobs-questions.js')).loadQuestions({force: true}); await new Promise(resolve => setTimeout(resolve, 20)); };
test('a question with nothing saved is answered or set aside, one with an answer to check is reviewed', async () => {
  const of = (kind, question, more = {}) => ({key: question, question, format: {kind: 'text', control: 'text', options: []}, details: {kind}, ...more});
  const node = await open([], [], {learned: [of('open', 'Main language?'), of('missing', 'Notice?'), of('contact', 'Phone?'), of('conflict', 'Office days?', {details: {kind: 'conflict', line: 'Two answers: 2 · 3'}}), of('taught', 'Team size?', {proposal: '5'})]});
  await reread();
  assert.deepEqual(node.querySelectorAll('.is-checks .qa-row').map(row => row.querySelectorAll('button')[0].textContent), ['Answer', 'Answer', 'Answer', 'Review', 'Yes, that’s right']);
});

test('the CV file is no answer: not listed and not counted', async () => {
  const node = await open([], [], {answers: [...ANSWERS, {id: 'a2', type: 'bulleted_list_item', text: 'CV file: uploaded from the Profile'}]});
  await reread();
  assert.ok(!rowTitles(node).includes('CV file'));
  assert.equal(view(node, 'confirmed').textContent, 'Confirmed 2');
});

test('a page that opens with its title: its explanation is no answer, an answer line up there still is', async () => {
  const node = await open([], [], {answers: [{id: 't', type: 'heading_1', text: 'Standard answers'}, {id: 'p', type: 'paragraph', text: 'Fields to confirm are guesses: replace them.'}, {id: 'b', type: 'bulleted_list_item', text: 'Driving licence: B'}, ...ANSWERS.slice(2)]});
  await reread();
  assert.ok(rowTitles(node).includes('Driving licence') && !/replace them/.test(node.textContent), node.textContent.slice(0, 300));
});
