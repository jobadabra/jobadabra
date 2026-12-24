// Guard: safety — the second look at a check the judge named (extension/check-second-look.js) goes on only when the page's reader AND the second answer find none; a check, a doubt, a held form or an unread page stays the person's.
// Why (24 Dec 2026, seen live, via coordinator 27): a filled form with only an invisible check's corner badge was handed over as "the site has a check", with nothing to solve. The opposite mistake, going past a real check, is worse.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {afterNone, secondLook} from '../../../../extension/check-second-look.js';
import {BADGE_RULE, CHECK_AGAIN_RULE, judgeForm} from '../../../lib/form-judge.js';

const FIRST = {answer: 'needs_person', botCheck: true}, CLEAR = {answer: 'ready', botCheck: false, check: 'none'};
const run = {session: 's1', mode: 'fill', manual: false, attempt: ''};
/** One second look over a page described by the arguments. -> {result, asked}. */
async function look({context = run, answer = FIRST, facts = {check: false, badge: true}, complete = true, second = CLEAR, sketch = {controls: []}} = {}) {
  let asked = 0;
  const result = await secondLook({context, answer, inPage: async () => facts, inspect: async () => (complete === null ? null : {requiredComplete: complete}), read: async () => ({sketch, seal: 'fresh'}),
    ask: async () => { asked++; if (second instanceof Error) throw second; return second; }});
  return {result, asked};
}

test('a full form where neither look finds a check goes on with the second verdict and the fresh page\'s seal', async () => {
  for (const mode of ['fill', 'auto']) assert.deepEqual((await look({context: {...run, mode}})).result, {answer: CLEAR, seal: 'fresh', sketch: {controls: [], cornerBadge: true}});
});

test('a check or a doubt in the second answer, no answer, or a failed ask stays the person\'s', async () => {
  for (const second of [{...CLEAR, check: 'check'}, {...CLEAR, check: 'unsure'}, {...CLEAR, check: undefined}, {...CLEAR, botCheck: true}, {answer: '', error: 'AI failed'}, null, new Error('busy')])
    assert.deepEqual((await look({second})).result, {answer: FIRST}, JSON.stringify(second));
});

test('the page\'s own reader finding a check, an unread page or an open field: the judge is not asked again', async () => {
  for (const page of [{facts: {check: true, badge: false}}, {facts: null}, {complete: false}, {complete: null}]) assert.deepEqual(await look(page), {result: {answer: FIRST}, asked: 0}, JSON.stringify(page));
});

// Why (24 Dec 2026, seen live, via coordinator 27): one required question was still empty and the page had only the badge; the form was held as a bot check, with no question named and no Send.
test('open questions and a check only the judge named: the questions come first, nothing is asked of the AI; a check the page\'s reader sees still holds', async () => {
  const open = {check: false, badge: true, open: 1};
  assert.deepEqual(await look({facts: open, complete: false}), {result: {answer: {...FIRST, questionsFirst: true}}, asked: 0});
  assert.deepEqual(await look({facts: {...open, check: true, badge: false}, complete: false}), {result: {answer: FIRST}, asked: 0}, 'a check on the page is the person\'s first');
  assert.deepEqual(await look({facts: {...open, open: 0}, complete: false}), {result: {answer: FIRST}, asked: 0}, 'no question to show (a page that is no form, a page check that says no for another reason): the check stands');
  assert.deepEqual(await look({facts: open, complete: null}), {result: {answer: FIRST}, asked: 0}, 'a page that could not be read');
  assert.deepEqual(await look({facts: {...open, badge: false}, complete: false}), {result: {answer: FIRST}, asked: 0}, 'no badge proven: a check drawn as a plain required tick box is an open field to the reader too, and stays a check');
  assert.equal((await look({facts: open, complete: false, context: {...run, manual: true}})).result.answer.questionsFirst, undefined, 'never on a form already held');
});

test('a form already held, one already sent, a read, or a page no run owns is never looked at again', async () => {
  for (const context of [{...run, manual: true}, {...run, attempt: 'a1'}, {...run, mode: 'read'}, null]) assert.deepEqual(await look({context}), {result: {answer: FIRST}, asked: 0});
  assert.equal((await look({answer: {answer: 'ready', botCheck: false}})).asked, 0, 'no check was named');
});

test('a hand-over for a check soon after a "none" is told once, with the time between; never after a second look that held', async () => {
  await look({context: {...run, session: 'cleared'}});
  await look({context: {...run, session: 'kept'}, second: {...CLEAR, check: 'unsure'}});
  const now = Date.now();   // clock: relative the module stamps its "none" with the real clock; the test only adds to that
  assert.deepEqual([Object.keys(afterNone('cleared', now + 5000)), afterNone('cleared', now + 6000), afterNone('kept', now)], [['afterNoneMs'], {}, {}]);
  await look({context: {...run, session: 'old'}});
  assert.deepEqual(afterNone('old', now + 11 * 60 * 1000), {}, 'not after ten minutes');
});

test('the app writes that hand-over down and reports it with fixed words only', async () => {
  const {heldAfterNone} = await import('../../../lib/check-resume.js'), {cleanProblem} = await import('../../../lib/problem-report.js');
  const lines = [], told = [];
  const hear = payload => heldAfterNone((...line) => lines.push(line), 's1', payload, said => told.push(said));
  hear({reason: 'captcha_runtime', post: 'judge', afterNoneMs: 4200});   // words-ok: our own hand-off reason id
  hear({reason: 'captcha_runtime', post: 'judge'});   // words-ok: our own hand-off reason id
  hear({reason: 'needs_user', afterNoneMs: 10});
  assert.deepEqual([lines.length, told], [1, [{key: 's1', signal: 'state', check: 'check-after-none', code: 'held', seconds: 4}]]);
  assert.deepEqual(cleanProblem(told[0]), {signal: 'state', check: 'check-after-none', code: 'held', seconds: 4});
});

const SKETCH = {url: 'https://jobs.example.test/apply', controls: [{type: 'text', label: 'Name', required: true, state: 'filled'}], buttons: ['Send'], frames: ['check.example.org']};
const said = {answer: 'ready', blocked_kind: '', needs: '', needs_kind: '', step: 'final', next_control: '', submit_control: 'Send', bot_check: false, login_wall: false, account_to_create: false, confidence: 0.97};
const model = (answer, seen = []) => ({messages: {create: async body => { seen.push(body); return {content: [{type: 'text', text: JSON.stringify(answer)}], stop_reason: 'end_turn'}; }}});

test('the judge\'s second answer clears a check only when both its fields say none', async () => {
  const again = async more => { const got = await judgeForm(model({...said, ...more}), SKETCH, {again: true}); return [got.check, got.botCheck, got.answer, got.submitControl]; };
  assert.deepEqual(await again({robot_check: 'none'}), ['none', false, 'ready', 'Send']);
  for (const more of [{robot_check: 'none', bot_check: true}, {robot_check: 'check'}, {}, {robot_check: 'no idea'}]) assert.deepEqual(await again(more), ['check', true, 'needs_person', ''], JSON.stringify(more));
  assert.deepEqual(await again({robot_check: 'unsure'}), ['unsure', true, 'needs_person', '']);
});

test('only the second look is asked the extra question, and a corner badge is said as what it is only when the page proved one', async () => {
  const asks = [], text = body => body.messages[0].content;
  await judgeForm(model(said, asks), SKETCH);
  await judgeForm(model({...said, robot_check: 'none'}, asks), {...SKETCH, cornerBadge: true}, {again: true});
  assert.deepEqual(asks.map(body => [text(body).includes(CHECK_AGAIN_RULE), text(body).includes(BADGE_RULE), 'robot_check' in body.output_config.format.schema.properties]), [[false, false, false], [true, true, true]]);
});
