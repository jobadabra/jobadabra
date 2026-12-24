// The review before Send (renderer/pages/ready-review.js, review-rows.js) through the real renderer over fictional calls: what can reject the person comes first, an answer nobody can read is said and
// never guessed, a correction goes to the app and what is being typed survives a new read.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {reviewGroups} from '../../../renderer/review-rows.js';

install();
const row = (label, value, extra = {}) => ({id: `page:${label}`, label, kind: 'text', value, readable: true, required: true, ...extra});
const ROWS = [row('Full name', 'Mara Lindqvist'), row('Do you have the right to work in France?', 'Yes', {kind: 'choice', options: ['Yes', 'No']}), row('When can you start?', '2027-03-01', {kind: 'date'}),
  row('LinkedIn profile', '', {required: false}), row('Which tools do you use?', '', {kind: 'page', readable: false, required: false}), row('Level', '', {kind: 'page', readable: false}), row('Send me news', '', {kind: 'tick', required: false})];
const KNOCK = ['Do you have the right to work in France?', 'When can you start?'];
let answer = {ok: true, rows: ROWS, saved: [{...row('Phone', '+41 00'), saved: true}], savedAt: 5, open: []}, sent = [], setResult = {ok: true, open: [], needsYou: false};
globalThis.window.pilot = {reviewRead: async () => answer, reviewSet: async (id, ask) => { sent.push([id, ask]); return setResult; }, reviewFile: async () => ({ok: false, why: 'cancelled'})};
const {readyReview, answerWords} = await import('../../../renderer/pages/ready-review.js');
const text = node => node.textContent, rowsOf = review => [...review.root.querySelectorAll('.rv-row')];
const made = (on = {}) => { const said = []; return {said, review: readyReview({session: 's1', knockouts: () => KNOCK, on: {showLive: () => said.push('live'), toast: (...words) => said.push(words), changed: () => said.push('changed'), needsYou: () => said.push('needs you'), ...on}})}; };

test('what can reject the person and a required answer nobody can read come first; the rest keeps the form\'s order', () => {
  const {first, rest, rejects} = reviewGroups(answer, KNOCK);
  assert.deepEqual([first.map(one => one.label), rejects], [['Do you have the right to work in France?', 'When can you start?', 'Level'], true]);
  assert.deepEqual(rest.map(one => one.label), ['Full name', 'LinkedIn profile', 'Which tools do you use?', 'Send me news', 'Phone']);
  const long = `${'Are you allowed to work here? '.repeat(6)}`;
  assert.equal(reviewGroups({rows: [row(long, 'Yes')]}, [long.slice(0, 120)]).first.length, 1, 'the report cuts a long question');
});

test('a text the AI wrote and nobody read yet comes first, whole and marked, also when the form\'s report comes after the read', async () => {
  let written = [];
  const why = 'Why do you want to work here?', before = answer;
  answer = {ok: true, rows: [row('Full name', 'Mara'), row(why, 'A long answer', {kind: 'long'}), row('When can you start?', '2027-03-01', {kind: 'date'})], saved: [], open: []};
  const review = readyReview({session: 's1', knockouts: () => KNOCK, unread: () => written, on: {showLive() {}, toast() {}, changed() {}, needsYou() {}}});
  await review.read();
  assert.match(text(rowsOf(review)[1]), /Full name/, 'nothing marks it yet: the form\'s order');
  written = [why];
  review.regroup();
  assert.deepEqual(rowsOf(review).map(node => node.rowName.split('\n')[1]), ['When can you start?', why, 'Full name'], 'after the ones that can reject');
  const node = rowsOf(review)[1];
  assert.match(text(node), /Read this first/);
  assert.equal(node.querySelectorAll('.is-long').length, 0, 'not cut to three lines');
  answer = before;
});

test('each answer is said as it stands in the form, or said to be unreadable, empty or saved', async () => {
  assert.deepEqual(ROWS.map(answerWords), ['Mara Lindqvist', 'Yes', 'March 1, 2027', 'Left empty', 'Can\'t be read here. Look at it in the live page.', 'Can\'t be read here. Look at it in the live page.', 'Not ticked']);
  const {review} = made();
  assert.match(text(review.root), /Reading the form/);
  await review.read();
  assert.deepEqual([review.state, review.count, rowsOf(review).length], ['read', 8, 8]);
  assert.match(text(rowsOf(review).at(-1)), /Phone.*from an earlier step/);
  review.markChanged(['Full name']);
  assert.match(text(rowsOf(review).find(node => /Full name/.test(text(node)))), /Changed since you read it/);
});

test('a text answer too long for one line is edited in a multi-line box, a short one in a one-line box (A144)', async () => {
  const saved = answer, why = 'Why do you want to work here?', longText = 'Because of the work. '.repeat(15);
  answer = {ok: true, rows: [row('Full name', 'Mara'), row(why, longText)], saved: [], open: []};
  const {review} = made();
  await review.read();
  const find = label => rowsOf(review).find(each => text(each).includes(label)), open = label => { find(label).querySelector('button').click(); return find(label); };   // the row is drawn anew when it opens
  assert.ok(open(why).querySelector('textarea'), 'a 300-character answer gets a text area');
  assert.ok(open('Full name').querySelector('input'), 'a name stays a one-line box');
  answer = saved;
});

test('a correction is written into the form; what is typed survives a new read; a refused one stays in its box', async () => {
  const {review, said} = made();
  await review.read();
  const name = () => rowsOf(review).find(node => /Full name/.test(text(node)));
  name().querySelector('button').click();
  const box = name().querySelector('input');
  assert.equal(box.value, 'Mara Lindqvist');
  box.value = 'Mara L.'; box.dispatch('input');
  await review.read();
  assert.equal(name().querySelector('input').value, 'Mara L.');
  setResult = {ok: false, why: 'refused'};
  const use = () => [...name().querySelectorAll('button')].find(node => text(node) === 'Use');
  const spoken = () => said.filter(each => each !== 'changed');
  use().click();
  assert.equal(review.busy, 1, 'Send waits while the correction is on its way (ready-drawer canSend)');
  await new Promise(setImmediate);
  assert.equal(review.busy, 0);
  assert.deepEqual([sent.at(-1), spoken().at(-1)[0], name().querySelector('input').value], [['s1', {id: 'page:Full name', label: 'Full name', value: 'Mara L.'}], 'The form did not take this answer', 'Mara L.']);
  setResult = {ok: true, open: ['Full name'], needsYou: true};
  use().click(); await new Promise(setImmediate); await new Promise(setImmediate);
  assert.deepEqual([!!name().querySelector('input'), spoken().at(-1)], [false, 'needs you']);
});

test('a page that does not answer shows no answers, only Read it again', async () => {
  answer = {ok: false};
  const {review} = made();
  await review.read();
  assert.deepEqual([review.rows(), rowsOf(review).length], [null, 0]);
  assert.match(text(review.root), /did not answer.*Read it again/);
});

test('A293: a form that comes back after a restart marks only an answer that is really different from the one that was read', async t => {
  const before = answer, kept = new Map();
  globalThis.localStorage = {getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)};
  t.after(() => { answer = before; delete globalThis.localStorage; });
  const page = (load, values) => ({ok: true, saved: [], open: [], rows: Object.entries(values).map(([label, value]) => ({...row(label, value), id: `page:${load}:${label}`}))});   // a new id at each load, as on Ashby
  const all = {Name: 'Mara Lindqvist', 'E-mail': 'mara@example.test', City: 'Bern'}, empty = {Name: '', 'E-mail': '', City: ''};
  const marked = review => rowsOf(review).filter(node => /Changed since you read it/.test(text(node))).map(node => node.rowName.split('\n')[1]);
  const opened = waits => readyReview({session: 'back', waits, on: {showLive() {}, toast() {}, changed() {}, needsYou() {}}});
  answer = page(1, all);
  await opened().read();
  assert.doesNotMatch([...kept.values()].join(''), /Mara|mara@|Bern|Name|City/, 'no answer and no question is kept in words');

  // The restart: the drawer is open while the form is filled again, and its reports come one by one.
  let ready = false;
  answer = page(2, empty);
  const review = opened(() => ready);
  await review.read();
  await review.follow({id: 'back', left: 3, missing: ['Name', 'E-mail', 'City']});
  answer = page(2, all);
  await review.follow({id: 'back', left: 0, filled: Object.keys(all)});
  assert.equal(review.state, 'reading', 'nothing of a form being filled is shown as its answers');
  ready = true; review.regroup(); await new Promise(setImmediate);
  assert.deepEqual([review.state, marked(review)], ['read', []], 'the same answers');

  // The next one brings back a different city, and in the same window the form is filled once more.
  answer = page(3, {...all, City: 'Zurich'});
  const next = opened(() => ready);
  await next.read();
  assert.deepEqual(marked(next), ['City']);
  ready = false; answer = page(4, empty);
  await next.follow({id: 'back', left: 3});
  ready = true; answer = page(4, all); next.regroup(); await new Promise(setImmediate);
  assert.deepEqual(marked(next), [], 'the answer that was read is back');
});
