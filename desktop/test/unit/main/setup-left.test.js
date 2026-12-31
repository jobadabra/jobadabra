// What a person who turns away during setup is reported as: the step, the way to an AI they tried, and fixed words; never twice the same, nothing once setup is done.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {connectTries, routeOf} from '../../../lib/connect-tries.js';
import {startAttempt, startFlowHealth} from '../../../lib/flow-health.js';
import {left, watchLeft} from '../../../lib/setup-funnel.js';

test('nothing tried, a try that failed, one still waiting, a connected AI, setup done', () => {
  assert.deepEqual(left({wizardStep: 'ai'}), {step: 'left', where: 'ai', way: 'none', why: 'not-tried'});
  assert.deepEqual(left({wizardStep: 'ai'}, {route: 'built-in', reason: 'free-failed', stalled: false}), {step: 'left', where: 'ai', way: 'built-in', why: 'failed', code: 'free-failed'});
  assert.deepEqual(left({wizardStep: 'ai'}, {route: 'claude', reason: 'no-answer', stalled: true}), {step: 'left', where: 'ai', way: 'claude', why: 'unfinished'});
  assert.deepEqual(left({wizardStep: 'cv', aiEngine: 'api', aiFree: true}), {step: 'left', where: 'cv', way: 'built-in', why: 'connected'});
  assert.equal(left({setupDone: true}), null);
});

test('a real failed AI try is reported once when the person turns to another app or quits', async t => {
  startFlowHealth(null);
  const attempt = startAttempt('ai', 'built-in');
  attempt.end('failed', 'free-failed');
  t.after(() => startAttempt('ai', 'built-in').end('ok'));
  const app = new EventEmitter(), sent = [], kept = {wizardStep: 'ai'};
  let on = false;
  watchLeft({app, storage: {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)}, getTelemetry: () => ({enabled: () => on, record: (kind, event) => sent.push([kind, event]), flush: async () => {}}), tries: () => ({ai: connectTries().ai && {...connectTries().ai, route: routeOf('ai')}})});
  app.emit('browser-window-blur');   // reports off: nothing is sent, and nothing is remembered as sent
  assert.equal(kept.setupLeft, undefined);
  on = true;
  app.emit('browser-window-blur');
  app.emit('before-quit');
  assert.deepEqual(sent, [['setup', {step: 'left', where: 'ai', way: 'built-in', why: 'failed', code: 'free-failed'}]]);
});
