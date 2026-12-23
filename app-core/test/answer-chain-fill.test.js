// How each answer of a fill came about (extension/page/answer-chain.js on a real page, put together by extension/answer-chain.js): places in order, why each was taken or not, and the AI's fact.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_SOURCE as AI, chainOf, withQuote } from '../../extension/answer-chain.js';
import { answersFrom, promptMark } from '../src/answer-from.js';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom(), skip = JSDOM ? false : 'jsdom is not installed here';
const box = (id, label) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="text"></div>`;
const open = () => openPage(JSDOM, `<form>${box('first_name', 'First name')}${box('rate', 'Day rate')}${box('notice', 'Notice period')}${box('hobby', 'Favourite hobby')}<button>Send</button></form>`);
const fill = (window, answers, kept = []) => window.__jobadabraExtensionFill(answers, { first_name: 'Ada' }, kept && { keptAnswers: kept }, '', false);
const RATE = { field: 'rate', question: 'Day rate', value: '❓', source: 'kit', confidence: 'high' };
const NOTICE = { field: 'notice', question: 'Notice period', value: '2 months', source: AI, use: 'fill', fact: 'notice_period', category: 'normal', confidence: 'high', quote: 'Notice: 2 months' };
const plainly = (value) => JSON.parse(JSON.stringify(value));   // lists made in the test page are of another realm
const of = (chain, question) => chain.find((each) => each.question.startsWith(question));
const short = (steps) => plainly(steps).map((each) => [each.place, each.result, each.reason || '']);

test('each question says where it was looked for, in order, and why nothing was found', { skip }, async () => {
  const window = open(), first = await fill(window, [RATE]), later = await fill(window, [NOTICE], null);
  assert.ok(!JSON.stringify([first, later]).includes('2 months'), 'the values stay out of the fill\'s result');
  const trace = first.trace.map((row) => later.trace.find((each) => each.label === row.label && each.source) || row);
  const chain = chainOf({ page: window.__jobadabraTakeChain(), trace, values: [{ label: 'Notice period', value: '2 months' }], kit: [{ question: 'Day rate', answer: '❓' }], hasKit: true, sent: ['notice', 'hobby'],
    ai: { answers: [], by: { model: 'm-1', prompt: 'abc', read: ['Profile'], from: { notice: 'Profile' } } } });
  assert.deepEqual(short(of(chain, 'Day rate').looked), [['kit', 'rejected', 'our_mark'], ['your details', 'nothing', 'no such detail'], ['AI', 'nothing', 'not asked']]);
  assert.equal(of(chain, 'Day rate').won, null);
  assert.deepEqual(short(of(chain, 'Favourite').looked), [['kit', 'nothing', 'the kit has no such question'], ['your details', 'nothing', 'no such detail'], ['AI', 'nothing', 'it gave no answer']]);
  assert.equal(of(chain, 'First name').won.place, 'your details');
  const { won, kept } = of(chain, 'Notice');
  assert.deepEqual([won.place, won.fact, won.quote, won.model, kept], ['AI', 'notice_period', 'Notice: 2 months', 'm-1', '2 months']);
  assert.match(won.note, /the line is in: Profile/);
  assert.deepEqual(Object.values(window.__jobadabraTakeChain()), [], 'taken once');
});

test('the person\'s own answer wins and the kit\'s is written down as second', { skip }, async () => {
  const window = open(), { trace } = await fill(window, [{ ...RATE, value: '500' }], [{ field: 'rate', label: 'Day rate', value: '700', mine: true }]);
  const rate = of(chainOf({ page: window.__jobadabraTakeChain(), trace, hasKit: true }), 'Day rate');
  assert.deepEqual(plainly(rate.looked).slice(0, 2).map((each) => [each.place, each.result, each.value]), [['you', 'found', '700'], ['kit', 'rejected', '500']]);
  assert.equal(rate.won.place, 'you');
});

test('a field the person cleared, a kit answer held for the AI, and an answer given back by the app', { skip }, async () => {
  const window = open(), { trace } = await fill(window, [NOTICE], [{ field: 'rate', label: 'Day rate', cleared: true }]);
  const chain = chainOf({ page: window.__jobadabraTakeChain(), trace, kit: [{ question: 'Favourite hobby', answer: 'Chess' }], ai: { kept_fields: ['notice'] }, useAI: false });
  assert.deepEqual(short(of(chain, 'Day rate').looked)[0], ['you', 'rejected', 'cleared']);
  assert.equal(of(chain, 'Notice').won.place, 'the earlier fill');
  assert.equal(of(chain, 'Favourite').looked[0].result, 'rejected');
  assert.equal(of(chain, 'Favourite').looked.at(-1).reason, 'the AI is off');
});

test('a kit answer held back before the page says why: our own mark, or a start date that has passed', { skip }, async () => {
  const window = open(), { trace } = await fill(window, []), kit = [{ question: 'Day rate', answer: '❓' }, { question: 'Notice period', answer: 'From 1 March 2020' }];
  const chain = chainOf({ page: window.__jobadabraTakeChain(), trace, kit, stopped: [{ question: 'Day rate', reason: 'our_mark' }, { question: 'Notice period', reason: 'old_date' }] });
  assert.deepEqual([short(of(chain, 'Day rate').looked)[0], short(of(chain, 'Notice').looked)[0]], [['kit', 'rejected', 'our_mark'], ['kit', 'rejected', 'old_date']]);
});

test('a broken record never stops the fill', { skip }, async () => {
  const window = open(), given = [{ ...RATE, value: '500' }, null].slice(0, 1);
  Object.defineProperty(given[0], 'fact', { get() { throw new Error('x'); }, enumerable: false });
  window.__jobadabraFillKit.chain.offered({ given: null, all: null, held: null });
  await fill(window, [{ ...RATE, value: '500' }]);
  assert.equal(window.document.getElementById('rate').value, '500');
});

test('the place of a quoted line is named, never the line; a short quote names none', () => {
  const said = answersFrom([{ field: 'a', source: 'Notice period:  2 months' }, { field: 'b', source: 'Yes' }, { field: 'c' }], { profile: 'Lives in Bern', standard: '- **Notice period**: 2 months\n- Yes' });
  assert.deepEqual(said, { read: ['What we learned', 'Profile'], from: { a: 'What we learned' } });
  assert.notEqual(promptMark('one'), promptMark('two'));
});

test('A265: an answer the app gave back from the earlier fill is named so in the fill, never as the AI\'s', () => {
  const named = ['kept', 'asked', 'offered', 'plain'].map((field) => withQuote({ field, value: 'x', use: field === 'offered' ? 'propose' : field === 'plain' ? undefined : 'fill' }, ['kept', 'offered', 'plain']).source);
  assert.deepEqual(named, ['the earlier fill', AI, AI, 'the earlier fill']);   // one with no `use` is typed too (page/fill-plan.js)
});
