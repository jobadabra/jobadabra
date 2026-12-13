// Every kind of work has its line in the quit pop-up's table (lib/quit-kinds.js), so a new kind is decided and never offered Always on by accident.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rows} from '../../../i18n/catalogs/quit-labels.js';
import {TASKS} from '../../../lib/pipeline-lines.js';
import {alwaysOnHelps, IMPORTANT_KINDS, TASK_KINDS} from '../../../lib/quit-kinds.js';

test('the table names exactly the work there is: a new kind without a line fails here', () => {
  assert.deepEqual(Object.keys(TASK_KINDS).sort(), [...Object.keys(TASKS), 'search', 'mail'].sort());
  assert.deepEqual(Object.keys(IMPORTANT_KINDS).sort(), Object.values(rows).map(values => values[0]).sort());   // quit-label-coverage.test.js ties these labels to every producer
  for (const value of [...Object.values(TASK_KINDS), ...Object.values(IMPORTANT_KINDS)]) assert.equal(typeof value, 'boolean');
});

test('offered when a search, scoring or an application is among the running work, not for an export or a CV', () => {
  assert.equal(alwaysOnHelps({busy: {kind: 'search'}}), true);
  assert.equal(alwaysOnHelps({busy: {}}), true, 'a run without a kind is a search');
  assert.equal(alwaysOnHelps({busy: {kind: 'today'}}), true);
  assert.equal(alwaysOnHelps({important: ['Exporting your data'], sessions: [{}]}), true);
  assert.equal(alwaysOnHelps({busy: {kind: 'tailor'}, queue: [{kind: 'search'}]}), true);
  assert.equal(alwaysOnHelps({important: ['Exporting your data']}), false);
  assert.equal(alwaysOnHelps({busy: {kind: 'tailor'}, queue: [{kind: 'mail'}]}), false);
  assert.equal(alwaysOnHelps({busy: {kind: 'something new'}}), false);
});
