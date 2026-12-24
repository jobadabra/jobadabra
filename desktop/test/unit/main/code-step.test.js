// The code step's main side (lib/code-step.js) over a fictional page: who may have it, Send once, and "refused" only from the judge's reading of that Send.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {codeAsked, createCodeStep, forgetCode, judged, noteCodeAsked} from '../../../lib/code-step.js';
import {createAnnounce} from '../../../lib/background-announce.js';
import {stateWords} from '../../../lib/background-apply-words.js';
import {placeOf} from '../../../lib/waiting-place.js';
import {groupWaiting} from '../../../lib/waiting-groups.js';
import {markOf} from '../../../renderer/step-mark.js';
import {buttonOf, nextStep} from '../../../renderer/next-step.js';

const SENT = {state: 'needs_user_handoff', reason: 'captcha_runtime', submittedAt: 5};
function setup(background = SENT) {
  const page = {boxes: 8, filled: 0, address: 'ada@example.com', answered: false}, calls = [], lines = [], told = [], now = {at: 1000};
  const core = {readCode: async () => (page.gone ? null : {boxes: page.boxes, filled: page.filled, address: page.address, answered: page.answered}), useCode: async () => { page.filled = 8; return {ok: true}; },
    clearCode: async () => { calls.push('clear'); page.filled = 0; }, pressCode: async (_, control) => { calls.push(`press ${control}`); return {ok: true}; }};
  const cdp = {send: async () => ({}), on: () => {}, detach: async () => {}};
  const run = {background, open: true};
  const step = createCodeStep({page: async () => (run.open ? 'ws://127.0.0.1:1/devtools/page/1' : null), background: () => run.background, control: async () => 'Submit application', clock: () => now.at, openCdp: async () => cdp, core, told: session => told.push(codeAsked(session)), log: (...line) => lines.push(JSON.stringify(line))});
  return {step, page, calls, lines, told, now, run};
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

// Owner, 23 Dec 2026, on the picture: the row said "Robot check" and the bell "the site has a check" where the drawer asked for the code.
test('the row, the bell and the away message say what the drawer says: a code when the judge read one and its boxes are there', async () => {
  const say = async (verdict, boxes) => {
    const id = 'r5', heard = [];
    await noteCodeAsked(id, verdict, async () => boxes);
    const item = {id, kind: 'form', url: 'https://jobs.example.test/1', company: 'Northwind', title: 'Engineer', background: {...SENT, codeAsked: codeAsked(id)}};
    createAnnounce((title, _, __, ___, extra) => heard.push(`${title} / ${extra.step}`)).announce(item, 'captcha_runtime', SENT);
    const step = nextStep(item), [group] = groupWaiting([{reason: 'captcha_runtime', background: item.background}], placeOf);
    return {row: [markOf(step).text, buttonOf(step)], bell: heard, note: stateWords(item.background), away: group.key, drawer: (await setup().step.look(id)).asks};
  };
  assert.deepEqual(await say({botCheck: true, codeAsked: true}, true), {row: ['Code in your email', 'Enter the code'], bell: ['Northwind: enter the code from your email / Enter the code'], note: 'Enter the code from your email.', away: 'one', drawer: true});
  const check = {row: ['Robot check', 'Solve the check'], bell: ['Northwind: the site has a check / Solve'], note: 'The site has a check for you. Solve it, and your application goes on from there.', away: 'captcha', drawer: false};
  assert.deepEqual(await say({botCheck: true}, true), check, 'boxes of a robot check the judge read are no code');
  assert.deepEqual({...await say({botCheck: true, codeAsked: true}, false), drawer: false}, check, 'no box to put it in: the drawer opens the page, and the row says so');
});

test('a check nobody has read yet: the drawer\'s look finds the code and the row follows, and it goes when the page asks no more', async () => {
  const {step, page, told} = setup(), id = 'r6';
  assert.equal((await step.look(id)).asks, true); await step.look(id);
  assert.deepEqual([told, codeAsked(id)], [[true], true]);
  page.gone = true;
  assert.deepEqual([await step.look(id), told, codeAsked(id)], [{asks: false}, [true, false], false]);
  await noteCodeAsked(id, {botCheck: true, codeAsked: true}, async () => true);
  forgetCode(id);
  assert.equal(codeAsked(id), false, 'a form filled again starts clean');
});

test('a closed page has no code to type: the row goes on, it does not ask for the code', () => {
  const item = {id: 'r7', kind: 'form', background: {...SENT, codeAsked: true}};
  assert.deepEqual(nextStep(item, {closed: true})[0], 'Continue');
});
