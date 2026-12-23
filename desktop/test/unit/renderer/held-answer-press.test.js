// The owner's 0.9.71 retest, A01 (via coordinator 27): Continue filling on a held form writes the answer into its page. Since 22 Dec 2026 ("The saving decision should happen automatically") nobody is asked
// whether to keep it: main keeps each answer by the app's own verdict (lib/answer-keeping.js) and one toast names what was saved for next time. The drawer's press over a fictional window bridge; no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {SUPPORTED_LOCALES, setLocale} = await import('../../../i18n/index.js');
const calls = [], reusable = new Set(['Notice period', 'Salary']);
let reply = {ok: true, written: [{label: 'Notice period', found: true, ok: true}], judged: true}, keepReply = null;
globalThis.window.pilot = {
  sessionAnswerHeld: async (id, answers) => { calls.push(['inPage', id, answers]); return reply; },
  keepAnswer: async (question, value, session) => { calls.push(['kept', question, value, session]); return keepReply || {ok: true, saved: reusable.has(question)}; },
};
const {answerInPage, keepAnswers} = await import('../../../renderer/pages/held-answer-press.js');
const item = {id: 's1', url: 'https://jobs.example.test/lakeside', company: 'Lakeside Payments'}, given = [{question: 'Notice period', value: 'One month'}];
const toasts = [], on = {toast: (...args) => toasts.push(args)};
const names = () => calls.map(([name]) => name);
const reset = () => { calls.length = 0; toasts.length = 0; keepReply = null; reply = {ok: true, written: [], judged: true}; };

const settled = () => new Promise(resolve => setImmediate(resolve));   // the keeping is not awaited by the press

test('the answer goes into the page, then main keeps it by its own verdict; the person is asked nothing, no toast: each answer hears where it was kept', async () => {
  reset();
  keepReply = null;
  const told = [], one = (question, value) => ({question, value, toldSaved: saved => told.push([question, saved])});
  assert.equal(await answerInPage(item, [one('Notice period', 'One month'), one('Why this company?', 'I like it')], on), 'done');
  await settled();
  assert.deepEqual(calls, [['inPage', 's1', [{label: 'Notice period', value: 'One month'}, {label: 'Why this company?', value: 'I like it'}]], ['kept', 'Notice period', 'One month', 's1'], ['kept', 'Why this company?', 'I like it', 's1']]);
  assert.deepEqual(told, [['Notice period', null], ['Why this company?', {here: true}]], 'saved without a named record says nothing; the other stays with this application');
  keepReply = {ok: true, saved: true, record: {question: 'Main programming language', answer: 'Mostly Go'}};
  await answerInPage(item, [one('Which language do you use most?', 'go mostly')], on);
  await settled();
  assert.deepEqual(told.at(-1)[1], {record: keepReply.record}, 'the general words it was saved in');
  assert.equal(toasts.length, 0);
});

test('a page that is gone goes back to Fill it again; a page that took nothing says so and keeps nothing', async () => {
  reset(); reply = {ok: false, gone: true};
  assert.equal(await answerInPage(item, given, on), 'gone');
  reply = {ok: false, written: [{label: 'Notice period', found: false, ok: false}]};
  assert.equal(await answerInPage(item, given, on), 'refused');
  assert.deepEqual(names(), ['inPage', 'inPage'], 'nothing kept');
  assert.deepEqual(toasts.at(-1).slice(0, 2), ['The form did not take your answer', 'Notice period: type it in the live page.']);
});

// A178 (0.9.94, live): the toast was titled "Continue filling" and said "press Continue" on a drawer with no such button.
test('a refused Use names the question and the step that works, and no button: nothing back, a failed call, an answer too long', async () => {
  for (const [given_, words] of [[{ok: false, written: []}, 'Notice period: type it in the live page.'], [{ok: false, error: 'The browser did not answer.'}, 'The browser did not answer.'],
    [{ok: false, tooLong: true}, 'Essay: at most 4000 characters. Shorten it, or type it in the live page.']]) {
    reset(); reply = given_;
    await answerInPage(item, given_.tooLong ? [...given, {question: 'Essay', value: 'x'.repeat(4001)}] : given, on);
    assert.deepEqual(toasts.map(toast => toast.slice(0, 2)), [['The form did not take your answer', words]]);
    assert.doesNotMatch(toasts[0].slice(0, 2).join(' '), /Continue/);
  }
});

test('one of two answers refused: one notice names that field, nothing is kept, the drawer keeps what was typed (refused, no redraw)', async () => {
  reset();
  reply = {ok: false, written: [{label: 'Notice period', found: true, ok: true}, {label: 'Salary', found: true, ok: false}]};
  assert.equal(await answerInPage(item, [...given, {question: 'Salary', value: '90000'}], on), 'refused');
  assert.deepEqual(names(), ['inPage'], 'nothing kept');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0][1], /Salary/);
  assert.doesNotMatch(toasts[0][1], /Notice period/);
});

test('several questions: each answer is kept as soon as it is in, so a drawer closed before the last one loses none', async () => {
  reset();
  assert.equal(await answerInPage(item, given, on, {more: true}), 'done');
  await settled();
  assert.deepEqual(names(), ['inPage', 'kept']);
  assert.equal(await answerInPage(item, [{question: 'Salary', value: '90000'}], on), 'done');
  await settled();
  assert.deepEqual(calls.filter(([name]) => name === 'kept').map(([, question]) => question), ['Notice period', 'Salary'], 'each once');
  assert.equal(toasts.length, 0);
});

test('an agreement ticked in the drawer goes in with its key and text, and is never kept as an answer', async () => {
  reset();
  const tick = {question: 'I certify this is accurate', tick: true, key: 'r-1', text: 'Everything here is accurate.'};
  assert.equal(await answerInPage(item, [tick], on), 'done');
  assert.deepEqual(calls, [['inPage', 's1', [{label: 'I certify this is accurate', tick: true, key: 'r-1', text: 'Everything here is accurate.'}]]], 'written, nothing kept');
  reset();
  assert.equal(await answerInPage(item, [...given, tick], on), 'done');
  await settled();
  assert.deepEqual(calls.filter(([name]) => name === 'kept').map(([, question]) => question), ['Notice period'], 'the typed answer beside it is still kept, alone');
});

// Codex review on #5020: the drawer's answers carry their control; an element cannot cross Electron's bridge, so the call failed before main could say the page was gone.
test('only the answer\'s own fields are sent to the page: never the drawer\'s control', async () => {
  reset(); reply = {ok: true, written: [{label: 'Notice period', found: true, ok: true}], judged: true};
  const control = {tagName: 'INPUT'};
  await answerInPage(item, [{question: 'Notice period', value: 'One month', input: control}, {question: 'I certify', tick: true, key: 'c-1', text: 'I certify it.', input: control}], on);
  assert.deepEqual(calls[0][2], [{label: 'Notice period', value: 'One month'}, {label: 'I certify', key: 'c-1', tick: true, text: 'I certify it.'}]);
});

test('the options picked of a several-choice question go in as a list with the field\'s key, and are never kept as an answer', async () => {
  reset();
  const picks = ['Excel', 'Python (pandas, NumPy)'];
  assert.equal(await answerInPage(item, [{question: 'Tools', key: 'g-1', picks}], on), 'done');
  assert.deepEqual(calls, [['inPage', 's1', [{label: 'Tools', key: 'g-1', picks}]]]);
});

test('an answer to a permit question that names no place is written and never kept (A86)', async () => {
  reset();
  const permit = {question: 'Are you authorized to work in the location of the role?', value: 'No'};
  reply = {ok: true, written: [{label: permit.question, found: true, ok: true}], formOnly: [permit.question]};
  assert.equal(await answerInPage(item, [permit], on, {more: true}), 'done');
  assert.equal(await answerInPage(item, [permit], on), 'done');
  assert.equal(names().includes('kept'), false, 'nothing to keep');
  reply = {ok: true, written: [{label: 'Notice period', found: true, ok: true}], formOnly: []};
  assert.equal(await answerInPage(item, given, on), 'done');
  await settled();
  assert.deepEqual(calls.filter(([name]) => name === 'kept'), [['kept', 'Notice period', 'One month', 's1']]);
});

test('a keeping that failed says so in one toast and stops; the answer is in the page', async () => {
  reset(); keepReply = {ok: false, error: 'Notion: down'};
  assert.equal(await answerInPage(item, [...given, {question: 'Salary', value: '90000'}], on), 'done');
  await settled();
  assert.deepEqual(calls.filter(([name]) => name === 'kept').length, 1, 'stopped at the first failure');
  assert.equal(toasts.length, 1);
  assert.deepEqual([toasts[0][0], toasts[0][1], toasts[0].at(-1)], ['Answer not saved', 'Notion: down', 'bad']);
});

test('on a closed form, an answer no kept copy could hold is said, not dropped; in the live page it is already there', async () => {
  reset(); keepReply = {ok: true, saved: false, here: false};
  assert.equal(await keepAnswers(given, on, item), false);
  assert.deepEqual([toasts[0][0], toasts.at(-1).at(-1)], ['Answer not saved', 'bad']);
  reset(); keepReply = {ok: true, saved: false, here: false};
  assert.equal(await keepAnswers(given, on, item, {inPage: true}), true);
  assert.equal(toasts.length, 0);
});

test('a question that ends its own sentence gets no colon after it, in every language', async () => {
  const ask = async question => { reset(); reply = {ok: false, written: [{label: question, ok: false}]}; await answerInPage(item, [{question, value: 'x'}], on); return toasts[0][1]; };
  assert.equal(await ask('Why here?'), 'Why here? Type it in the live page.');
  assert.equal(await ask('Why here? *'), 'Why here? * Type it in the live page.');
  assert.equal(await ask('Location'), 'Location: type it in the live page.');
  try {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      for (const question of ['Why here?', 'Tell us.', 'Note:']) {
        const words = await ask(question);
        assert.ok(words.startsWith(`${question} `), `${locale}: ${words}`);
        const next = words.slice(question.length + 1);
        assert.equal(next[0], next[0].toLocaleUpperCase(), `${locale}: ${words}`);
        assert.doesNotMatch(next, /^:/, `${locale}: ${words}`);
      }
      assert.match(await ask('Location'), /^Location\s?: /, locale);
    }
  } finally { setLocale('en'); }
});
