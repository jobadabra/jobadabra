import test from 'node:test';
import assert from 'node:assert/strict';
import {beginTry, connected, connectRead, connectTries, endTry} from '../../../lib/connect-tries.js';
import {trackFlow} from '../../../lib/flow-health.js';

test('a try keeps codes and counts only: an address, a password or a sentence never gets in', () => {
  const mine = beginTry('gmail', {attempt: 'Password: hunter2'}, 0);
  endTry('gmail', mine, 'failed', 'me@example.com', 4600);
  assert.deepEqual(connectTries().gmail, {step: '', reason: 'failed', seconds: 5, attempt: '', stalled: false, at: 4600});
  connected('gmail');
});

test('a failed or cancelled connection is kept without any technical reporting, and gone once it connects', async () => {
  await trackFlow('gmail', 'truto', attempt => { attempt.step('browser'); return {ok: false, code: 'timeout'}; });
  await trackFlow('google', 'connect', attempt => { attempt.step('consent'); return {ok: false, code: 'cancelled'}; });
  assert.deepEqual([connectTries().gmail.step, connectTries().gmail.reason, connectTries().google.reason], ['browser', 'timeout', 'cancelled']);
  await trackFlow('gmail', 'truto', () => ({ok: true}));
  assert.equal(connectTries().gmail, undefined);
  await trackFlow('cv', 'pdf', () => ({ok: false, code: 'refused'}));
  assert.equal(connectTries().cv, undefined, 'a CV import is not a connection');
});

// Privacy: whatever a connect handler answers, the kept try (the report's data) holds codes and counts only.
test('no connection keeps a password, a code, a cookie, a token or an address from its answer', async () => {
  const secret = ['me@example.com', 'hunter2 pass', 'https://x.example/?code=4/abc', 'li_at=AQEDsecret', '123456:AAH-botToken'];
  for (const flow of ['gmail', 'google', 'ai', 'linkedin-jobs', 'notion', 'telegram', 'cloud', 'tg-cloud']) {
    for (const value of secret) {
      await trackFlow(flow, 'press', () => ({ok: false, error: value, code: value, reason: value, token: value}), connectRead);
      assert.deepEqual(Object.keys(connectTries()[flow]).sort(), ['at', 'attempt', 'reason', 'seconds', 'stalled', 'step'], flow);
      assert.equal(connectTries()[flow].reason, 'failed', flow);
      assert.ok(!JSON.stringify(connectTries()[flow]).includes(value), flow);
    }
  }
});

// The states a press goes through (early review, 21 Dec 2026): waiting, a later press, a success, the person's turn.
test('a waiting press is a stall from its first press; an older ending never undoes a later one; the person\'s turn is no failure', () => {
  const first = beginTry('gmail', {attempt: '1abc2345'}, 1000);
  assert.deepEqual(connectTries(62_000).gmail, {step: '', reason: 'no-answer', attempt: '1abc2345', stalled: true, at: 1000, seconds: 61});
  const second = beginTry('gmail', {}, 5000);
  assert.equal(connectTries(62_000).gmail.at, 1000, 'pressed again while waiting: still the first start');
  endTry('gmail', first, 'failed', 'timeout', 6000);
  assert.equal(connectTries().gmail.stalled, true, 'the older press writes nothing');
  endTry('gmail', second, 'ok');
  endTry('gmail', first, 'failed', 'timeout', 7000);
  assert.equal(connectTries().gmail, undefined, 'nor after a success');
  const third = beginTry('cloud', {}, 0);
  endTry('cloud', third, 'handoff', 'choose');
  assert.equal(connectTries().cloud, undefined, 'choosing a repository is the person\'s turn');
});

test('a refused key is the person\'s to correct and still did not connect: it can be reported', async () => {
  await trackFlow('ai', 'api', () => ({ok: false, code: 'refused', handoff: true}));
  assert.equal(connectTries().ai.reason, 'refused');
  await trackFlow('cloud', 'github', () => ({ok: false, needsChoice: true}), connectRead);
  assert.equal(connectTries().cloud, undefined);
});
