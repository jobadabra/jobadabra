// The code step's main side (lib/code-step.js) over a fictional page: who may have it, Send once, and "refused" only from the judge's reading of that Send.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCodeStep, judged} from '../../../lib/code-step.js';

const SENT = {state: 'needs_user_handoff', reason: 'captcha_runtime', submittedAt: 5};
function setup(background = SENT) {
  const page = {boxes: 8, filled: 0, address: 'ada@example.com', answered: false}, calls = [], lines = [], now = {at: 1000};
  const core = {readCode: async () => (page.gone ? null : {boxes: page.boxes, filled: page.filled, address: page.address, answered: page.answered}), useCode: async () => { page.filled = 8; return {ok: true}; },
    clearCode: async () => { calls.push('clear'); page.filled = 0; }, pressCode: async (_, control) => { calls.push(`press ${control}`); return {ok: true}; }};
  const cdp = {send: async () => ({}), on: () => {}, detach: async () => {}};
  const run = {background, open: true};
  const step = createCodeStep({page: async () => (run.open ? 'ws://127.0.0.1:1/devtools/page/1' : null), background: () => run.background, control: async () => 'Submit application', clock: () => now.at, openCdp: async () => cdp, core, log: (...line) => lines.push(JSON.stringify(line))});
  return {step, page, calls, lines, now, run};
}

test('the code goes in, is sent once, and a refusal comes from the judge alone', async () => {
  const {step, page, calls, lines, now} = setup(), id = 'r1';
  assert.deepEqual(await step.look(id), {asks: true, boxes: 8, filled: 0, address: 'ada@example.com', sending: false, refused: false});
  assert.deepEqual(await step.use(id, 'K7QX92MB'), {ok: true});
  await step.send(id); await step.send(id);
  assert.deepEqual(calls, ['press Submit application'], 'never pressed twice');
  page.answered = true;
  assert.equal((await step.look(id)).sending, true, 'the page changed; nobody has read it yet');
  judged(id, {confirmation: false, botCheck: true}, 900);
  assert.equal((await step.look(id)).sending, true, 'a reading of the Send before this one does not count');
  now.at += 1; judged(id, {confirmation: false, botCheck: true}, now.at);
  const refused = await step.look(id);
  assert.deepEqual([refused.refused, refused.sending, refused.filled, calls.at(-1)], [true, false, 0, 'clear']);
  await step.use(id, 'K7QX92MC');
  assert.equal((await step.look(id)).refused, false, 'the next code starts clean');
  assert.equal(lines.join('').includes('K7QX'), false, 'the log never has the code');
  assert.equal(lines.join('').includes('ada@'), false);
});

test('silence is never a refusal, and an unread page is not one either', async () => {
  const {step, now, page} = setup(), id = 'r2';
  await step.use(id, 'K7QX92MB'); await step.send(id);
  now.at += 61000;
  assert.deepEqual([(await step.look(id)).sending, (await step.look(id)).refused], [false, false]);
  await step.send(id); page.answered = true; judged(id, {error: 'busy'}, now.at);
  assert.deepEqual([(await step.look(id)).sending, (await step.look(id)).refused], [false, false]);
});

test('no step before a Send, for another hand-over, or on a closed page', async () => {
  for (const background of [{...SENT, submittedAt: 0}, {...SENT, reason: 'sign_in_required'}, {...SENT, state: 'receipt_confirmed'}, null]) assert.deepEqual(await setup(background).step.look('r3'), {asks: false});
  const {step, run} = setup();
  run.open = false;
  assert.deepEqual([await step.look('r4'), await step.use('r4', 'K7QX92MB'), await step.send('r4')], [{asks: false}, {ok: false, why: 'gone'}, {ok: false, why: 'gone'}]);
});
