// A205 (owner, live on 0.9.97, 22 Dec 2026): the form held three answers we drafted and the drawer showed their boxes empty. The page's report carries our draft's text, the drawer puts it in
// the box, and the person's Use of it counts as read. The chain: extension/page/review-payload.js -> lib/review.js -> renderer/asked-items.js; extension/page/propose.js for the Use.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import * as review from '../lib/review.js';
import {shownQuestion} from '../renderer/full-question.js';
import {askedItems, readyDrafts, typedIn} from '../renderer/asked-items.js';
import {install} from './tiny-dom.js';

install();
const {askedList} = await import('../renderer/pages/asked-list.js');

const code = file => fs.readFileSync(new URL(`../../extension/page/${file}`, import.meta.url), 'utf8');
const DRAFT = 'I ran the on-call rota for two years.', QUESTION = 'Why this role?';
const box = (draft, value = DRAFT) => ({el: {tagName: 'TEXTAREA', value, hasAttribute: () => false, getAttribute: () => null}, label: QUESTION, required: true, filled: false, draft});
function payload(field) {
  const window = {}, document = {documentElement: {getAttribute: () => null}, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null};
  vm.runInNewContext(code('review-payload.js'), {window, document, getComputedStyle: () => ({}), location: {pathname: '/apply/1', href: 'https://jobs.example.test/apply/1'}});
  return window.__jobadabraReviewPayload({list: [field], account: false}, [], {agree: /$^/, find: () => null});
}
const session = {id: 'draft-1', url: 'https://jobs.example.test/apply/1', title: 'Analyst', company: 'Fabrikam', startedAt: '2026-12-22T10:00:00Z', kind: 'form'};
function report(field) {
  review._reset();
  review.report([session], {url: session.url, session: session.id, tab: 7, total: 1, left: 1, ...payload(field), page: 'form'});
  return review.allStates().find(state => state.id === session.id);
}
const drawer = field => askedItems(report(field))[0];

test('A205: the drawer’s box holds the answer we drafted, ready to use or change', () => {
  assert.deepEqual([drawer(box('draft')).label, drawer(box('draft')).suggested], [QUESTION, DRAFT]);
});

test('A205: an outline with a line still to complete may hold the person’s words: its text never leaves the page', () => {
  assert.equal(drawer(box('outline', '• Add: a number\nmy own words')).suggested, '');
});

test('A297: an outline with no such line is only our text, as a draft is: the drawer shows what stands in the form, still a question to answer', () => {
  const field = box('outline'), item = drawer(field), state = report(field);
  assert.deepEqual([item.label, item.suggested], [QUESTION, DRAFT]);
  assert.deepEqual([state.pending, readyDrafts({state: 'ready_for_review'}, state)], [[QUESTION], []], 'never counted as only to read');
});

test('A205: a draft shown in the drawer is still unread: left on the page’s count and in the drafts to read, and showing it writes nothing', () => {
  install();   // the journeys share one process: another one may have put its own page in place
  const state = report(box('draft'));
  assert.deepEqual([state.pending, readyDrafts({state: 'ready_for_review'}, state)], [[QUESTION], [QUESTION]]);
  const writes = [], list = askedList(state, {write: async (...args) => { writes.push(args); return 'done'; }});
  assert.deepEqual([list.answers()[0].value, writes], [DRAFT, []]);
});

test('A205: what the person typed stays over our draft at the next drawing, and a draft that arrives after an empty box still shows', () => {
  install();   // the journeys share one process: another one may have put its own page in place
  const state = report(box('draft'));
  const edited = askedList(state, {typed: typedIn([{question: QUESTION, value: 'My own words.'}])});
  assert.equal(edited.answers()[0].value, 'My own words.');
  const late = askedList(state, {typed: typedIn([{question: QUESTION, value: ''}])});
  assert.equal(late.answers()[0].value, DRAFT);
});

test('A205: a box the person edited in the form is no draft any more: none of our text reaches the drawer', () => {
  assert.equal(drawer(box(undefined, 'My own words.')).suggested, '');
});

async function use(person) {
  const input = {isConnected: true, type: 'textarea', tagName: 'TEXTAREA', value: DRAFT, dataset: {jobadabraDraft: 'draft'}, validity: {valid: true}, getAttribute: () => null, hasAttribute: () => false, closest: () => null};
  const window = {
    __jobadabraRequired: {clean: value => value.trim()}, __jobadabraReadBack: {answered: el => !!el.value},
    __jobadabraDescribeForm: async () => [{field: 'why', label: QUESTION}], __jobadabraExtensionFill: async ([{value}]) => { input.value = value; return {filled: 1}; },
  };
  vm.runInNewContext(code('propose.js'), {window, document: {documentElement: {className: ''}, getElementById: () => input, querySelector: () => null}});
  assert.equal((await window.__jobadabraFillOne(QUESTION, DRAFT, person)).ok, true);
  return input.dataset.jobadabraDraft;
}

test('A205: only the person’s Use counts a draft as read; an automatic refill (Full automation) leaves it a draft', async () => {
  assert.equal(await use(true), undefined);
  assert.equal(await use(false), 'draft');
});

test('A231: a statement over 500 letters goes from the page to the drawer’s wording whole', () => {
  const statement = `${'I certify that the facts given here are true and complete. '.repeat(10)}False statements are grounds for rejection.`;
  const window = {}, document = {documentElement: {getAttribute: () => null}, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null};
  const context = {window, document, getComputedStyle: () => ({}), location: {pathname: '/apply/1', href: session.url}};
  for (const file of ['required-mark.js', 'review-payload.js']) vm.runInNewContext(code(file), context);
  const sent = window.__jobadabraReviewPayload({list: [{el: null, label: statement, required: true, filled: false}], account: false}, [], {agree: /$^/, find: () => null});
  review._reset();
  review.report([session], {url: session.url, session: session.id, tab: 7, total: 1, left: 1, ...sent, page: 'form'});
  const state = review.allStates().find(each => each.id === session.id);
  assert.equal(shownQuestion(state.full, state.pending[0]), statement);
});
