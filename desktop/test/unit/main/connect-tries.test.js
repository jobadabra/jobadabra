import test from 'node:test';
import assert from 'node:assert/strict';
import {connected, connectRead, connectTries, noteTry} from '../../../lib/connect-tries.js';
import {trackFlow} from '../../../lib/flow-health.js';

test('a try keeps codes and counts only: an address, a password or a sentence never gets in', () => {
  noteTry('gmail', {step: 'consent', reason: 'me@example.com', seconds: 4.6, attempt: 'Password: hunter2', password: 'hunter2', url: 'https://accounts.example/?code=abc'}, 7);
  assert.deepEqual(connectTries().gmail, {step: 'consent', reason: 'failed', seconds: 5, attempt: '', stalled: false, at: 7});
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
