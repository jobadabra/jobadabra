// A job the hidden browser could not open is handed back with the launch's own reason in the app's log, so a repeat names its cause.
// Why (21 Dec 2026, coordinator 27 after #5027's red): the hand-off said only browser_session_unavailable, and the run could not tell why the tab did not open.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';

const rig = () => {
  const logged = [], record = {id: 's1', url: 'https://jobs.example.test/l', background: {}};
  const controller = createBackgroundApplyController({}, {
    store: {handoff: async () => ({mode: 'fill', state: 'needs_user_handoff', reason: 'browser_session_unavailable', session: 's1'})},
    browser: {start: async () => ({owner: 'o1'})}, terminals: {record: () => record, report: () => {}}, config: () => ({}), notify: () => {},
    log: (...args) => logged.push(args), token: () => 'fictional', port: 1});
  return {controller, logged: () => logged.filter(([, what]) => what === 'the hidden browser handed a job back')};
};

test('a tab that could not open is logged with the launch\'s own words; a hand-off without them adds no line', async () => {
  const one = rig();
  await one.controller.handle({owner: 'o1', session: 's1', action: 'manual', reason: 'browser_session_unavailable', detail: 'hidden browser window could not be opened'});
  assert.deepEqual(one.logged().map(([, , facts]) => facts), [{session: 's1', reason: 'browser_session_unavailable', detail: 'hidden browser window could not be opened'}]);
  const two = rig();
  await two.controller.handle({owner: 'o1', session: 's1', action: 'manual', reason: 'stopped'});
  assert.deepEqual(two.logged(), []);
});
