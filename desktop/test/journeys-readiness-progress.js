// A cold fictional form check shows the browser, queue, and assessment steps.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {setWindowSignal} from '../lib/server-hooks.js';

test('scenario: a slow cold readiness check shows its progress and opens no application session', async t => {
  let open;
  const startGate = new Promise(resolve => { open = resolve; });
  const steps = [], url = 'https://jobs.example.test/slow-ready';
  setWindowSignal((name, value) => { if (name === 'triageStep') steps.push(value); });
  const controller = createBackgroundApplyController({}, {
    store: {},
    browser: {ready: () => true, start: async () => { await startGate; return {owner: 'fixture'}; }},
    terminals: {list: () => [], byUrl: () => null, startForm: () => assert.fail('a check does not start an application')},
    token: () => 'fictional', port: 4242, config: () => ({}), log: () => {},
  });
  t.after(() => { open(); controller.cancelTriage(); setWindowSignal(() => {}); });
  const pending = controller.triageRead({url});
  assert.deepEqual(steps, [{url, step: 'browser'}]);
  open();
  const {jobs: [read]} = await controller.handle({action: 'poll', owner: 'fixture'});
  assert.deepEqual(steps, [{url, step: 'browser'}, {url, step: 'queued'}, {url, step: 'opening'}]);
  await controller.handle({action: 'triage-step', owner: 'fixture', session: read.session, step: 'judging'});
  assert.deepEqual(steps.at(-1), {url, step: 'judging'});
  await controller.handle({action: 'triage-read', owner: 'fixture', session: read.session, unreadable: true});
  assert.equal((await pending).unreadable, true);
});
