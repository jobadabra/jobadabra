// Which AI errors stop the fill until the person fixes something, and which are asked again (lib/ai/stop-of.js).
// Owner, 16 Dec 2026: "There should have been a stoppage in the desktop app, but also in the browser" (a Gemini key over its quota went on guessing).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AiLimit, AiUnavailable} from '../../../lib/ai/contract.js';
import {stopOf} from '../../../lib/ai/stop-of.js';

const withStatus = (error, status) => Object.assign(error, {cause: {status}});

test('a quota, a refused key, no credit and a signed-out plan stop; a short outage and any other error do not', () => {
  assert.equal(stopOf(new AiLimit('Gemini: your Google API key has no credit left or reached its quota', {final: true})), 'limit');
  assert.equal(stopOf(withStatus(new AiLimit('key refused', {final: true}), 401)), 'refused');
  assert.equal(stopOf(withStatus(new AiLimit('no credit', {final: true}), 402)), 'credits');
  assert.equal(stopOf(new AiLimit('Codex is not signed in')), 'signedOut');
  assert.equal(stopOf(Object.assign(new Error('Unauthorized'), {status: 403})), 'refused');
  assert.equal(stopOf(new AiUnavailable('Gemini: HTTP 503 UNAVAILABLE')), '');
  assert.equal(stopOf(new Error('not JSON')), '');
  assert.equal(stopOf(undefined), '');
});
