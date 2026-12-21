// The owner's 0.9.71 retest, A01 (via coordinator 27): Continue filling on a held form writes the answer into its page, keeps it for this application only, and asks separately before
// saving it for later applications. The drawer's press over a fictional window bridge; no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const calls = [];
let reply = {ok: true, written: [{label: 'Notice period', found: true, ok: true}], judged: true};
globalThis.window.pilot = {sessionAnswerHeld: async (id, answers) => { calls.push(['inPage', id, answers]); return reply; }, rememberAnswer: async (question, value) => { calls.push(['saved', question, value]); return {ok: true}; }};
const {answerInPage} = await import('../../../renderer/pages/held-answer-press.js');
const item = {id: 's1', url: 'https://jobs.example.test/lakeside', company: 'Lakeside Payments'}, given = [{question: 'Notice period', value: 'One month'}];
const toasts = [], on = {toast: (...args) => toasts.push(args)};

test('the answer goes into the page and is kept for this application only, unless the person says Save for next time', async () => {
  calls.length = 0;
  assert.equal(await answerInPage(item, given, on, async () => false), 'done');
  assert.deepEqual(calls, [['inPage', 's1', [{label: 'Notice period', value: 'One month'}]]], 'written into the page, never saved for reuse');
  calls.length = 0;
  assert.equal(await answerInPage(item, given, on, async () => true), 'done');
  assert.deepEqual(calls.map(([name]) => name), ['inPage', 'saved'], 'saved only after the person said so');
});

test('a page that is gone goes back to Fill it again; a page that took nothing says so and saves nothing', async () => {
  calls.length = 0; reply = {ok: false, gone: true};
  assert.equal(await answerInPage(item, given, on, async () => true), 'gone');
  reply = {ok: false, written: [{label: 'Notice period', found: false, ok: false}]};
  assert.equal(await answerInPage(item, given, on, async () => true), 'refused');
  assert.deepEqual(calls.map(([name]) => name), ['inPage', 'inPage'], 'nothing saved');
  assert.match(toasts.at(-1)[1], /did not take this answer/);
});

test('one of two answers refused: one notice names that field, nothing is saved, the drawer keeps what was typed (refused, no redraw)', async () => {
  calls.length = 0; toasts.length = 0;
  reply = {ok: false, written: [{label: 'Notice period', found: true, ok: true}, {label: 'Salary', found: true, ok: false}]};
  assert.equal(await answerInPage(item, [...given, {question: 'Salary', value: '90000'}], on, async () => true), 'refused');
  assert.deepEqual(calls.map(([name]) => name), ['inPage'], 'nothing saved');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0][1], /Salary/);
  assert.doesNotMatch(toasts[0][1], /Notice period/);
});

test('several questions: the keep question comes once, after the last answer, about all of them', async () => {
  calls.length = 0; reply = {ok: true, written: [], judged: true};
  let asked = 0;
  const ask = async () => { asked += 1; return true; }, salary = {question: 'Salary', value: '90000'};
  assert.equal(await answerInPage(item, given, on, ask, {more: true}), 'done');
  assert.equal(asked, 0);
  assert.equal(await answerInPage(item, [salary], on, ask, {earlier: given}), 'done');
  assert.equal(asked, 1);
  assert.deepEqual(calls.filter(([name]) => name === 'saved').map(([, question]) => question), ['Notice period', 'Salary']);
});

test('an agreement ticked in the drawer goes in with its key and text, and is never offered for saving', async () => {
  calls.length = 0; reply = {ok: true, written: [], judged: true};
  let asked = 0;
  const ask = async () => { asked += 1; return true; }, tick = {question: 'I certify this is accurate', tick: true, key: 'r-1', text: 'Everything here is accurate.'};
  assert.equal(await answerInPage(item, [tick], on, ask), 'done');
  assert.deepEqual([calls, asked], [[['inPage', 's1', [{label: 'I certify this is accurate', tick: true, key: 'r-1', text: 'Everything here is accurate.'}]]], 0], 'written, nothing asked or saved');
  calls.length = 0;
  assert.equal(await answerInPage(item, [tick], on, ask, {earlier: given}), 'done');
  assert.deepEqual([calls.filter(([name]) => name === 'saved'), asked], [[['saved', 'Notice period', 'One month']], 1], 'the typed answer before it is still asked about, alone');
});

// Codex review on #5020: the drawer's answers carry their control; an element cannot cross Electron's bridge, so the call failed before main could say the page was gone.
test('only the answer\'s own fields are sent to the page: never the drawer\'s control', async () => {
  calls.length = 0; reply = {ok: true, written: [{label: 'Notice period', found: true, ok: true}], judged: true};
  const control = {tagName: 'INPUT'};
  await answerInPage(item, [{question: 'Notice period', value: 'One month', input: control}, {question: 'I certify', tick: true, key: 'c-1', text: 'I certify it.', input: control}], on, async () => false);
  assert.deepEqual(calls[0][2], [{label: 'Notice period', value: 'One month'}, {label: 'I certify', key: 'c-1', tick: true, text: 'I certify it.'}]);
});

test('the options picked of a several-choice question go in as a list with the field\'s key, and are never offered for saving', async () => {
  calls.length = 0; reply = {ok: true, written: [], judged: true};
  let asked = 0;
  const picks = ['Excel', 'Python (pandas, NumPy)'];
  assert.equal(await answerInPage(item, [{question: 'Tools', key: 'g-1', picks}], on, async () => { asked += 1; return true; }), 'done');
  assert.deepEqual([calls, asked], [[['inPage', 's1', [{label: 'Tools', key: 'g-1', picks}]]], 0]);
});

test('an answer to a permit question that names no place is written, and never offered for later applications, also when the keep question comes after a later answer (A86)', async () => {
  const permit = {question: 'Are you authorized to work in the location of the role?', value: 'No'};
  let asks = 0;
  const ask = async () => { asks += 1; return true; };
  calls.length = 0; reply = {ok: true, written: [{label: permit.question, found: true, ok: true}], formOnly: [permit.question]};
  assert.equal(await answerInPage(item, [permit], on, ask, {more: true}), 'done');
  assert.equal(await answerInPage(item, [permit], on, ask), 'done');
  assert.equal(asks, 0, 'nothing to keep: not asked');
  reply = {ok: true, written: [{label: 'Notice period', found: true, ok: true}], formOnly: []};
  assert.equal(await answerInPage(item, given, on, ask, {earlier: [permit]}), 'done');
  assert.deepEqual(calls.filter(([name]) => name === 'saved'), [['saved', 'Notice period', 'One month']]);
});
