// Every kind of work has its line in the quit pop-up's table (lib/quit-kinds.js), so a new kind is decided and never offered Always on by accident.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {setLocale} from '../../../i18n/index.js';
import {taskLabel} from '../../../i18n/quit-labels.js';
import {rows} from '../../../i18n/catalogs/quit-labels.js';
import {TASKS} from '../../../lib/pipeline-lines.js';
import {alwaysOnHelps, IMPORTANT_KINDS, TASK_KINDS} from '../../../lib/quit-kinds.js';

test('the table names exactly the work there is: a new kind without a line fails here', () => {
  assert.deepEqual(Object.keys(TASK_KINDS).sort(), [...Object.keys(TASKS), 'search', 'mail', 'rescore'].sort());
  assert.deepEqual(Object.keys(IMPORTANT_KINDS).sort(), Object.keys(rows).sort());   // quit-label-coverage.test.js ties these labels to every producer
  for (const value of [...Object.values(TASK_KINDS), ...Object.values(IMPORTANT_KINDS)]) assert.equal(typeof value, 'boolean');
});

test('offered when a search, scoring or an application is among the running work, not for an export or a CV', () => {
  assert.equal(alwaysOnHelps({busy: {kind: 'search'}}), true);
  assert.equal(alwaysOnHelps({busy: {}}), true, 'a run without a kind is a search');
  assert.equal(alwaysOnHelps({busy: {kind: 'today'}}), true);
  assert.equal(alwaysOnHelps({busy: {kind: 'rescore'}}), true);
  assert.equal(alwaysOnHelps({important: ['Exporting your data'], sessions: [{}]}), true);
  assert.equal(alwaysOnHelps({busy: {kind: 'tailor'}, queue: [{kind: 'search'}]}), true);
  assert.equal(alwaysOnHelps({important: ['Exporting your data']}), false);
  assert.equal(alwaysOnHelps({busy: {kind: 'tailor'}, queue: [{kind: 'mail'}]}), false);
  assert.equal(alwaysOnHelps({busy: {kind: 'something new'}}), false);
});

// Why (13 Dec 2026, Gitar on #4699): one job's Re-score became its own kind and silently lost the offer; it is in no TASKS table, so the test above could not see it.
test('every task the app tracks has its line and its name in the quit question', () => {
  const source = fs.readFileSync(new URL('../../../lib/pipeline-tasks.js', import.meta.url), 'utf8');
  const kinds = new Set([...source.matchAll(/tracked\(storage, '(\w+)'/g)].map(found => found[1]));
  assert.ok(kinds.has('rescore') && kinds.has('search'));
  setLocale('de');   // in English the caller's own words are kept (the last test of this file: nothing after it reads the language)
  for (const kind of kinds) {
    assert.ok(kind in TASK_KINDS, `${kind} has no line in lib/quit-kinds.js`);
    assert.ok(taskLabel(kind, () => ''), `${kind} has no name in i18n/quit-labels.js`);
  }
});
