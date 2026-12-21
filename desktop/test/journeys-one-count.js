// A98 scenario: one form's count goes from the page's panel to the app and reads the same everywhere, registered by journeys.test.js (it sits at its size limit).
// Owner's live test of 0.9.85: one form read 8 of 8 in the drawer, 7 of 8 in its steps and 6 of 7 in the panel. Owner, 22 Dec 2026, AskUserQuestion: "Required + CV upload (Recommended)".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {sessionSteps, oneCount} from '../renderer/session-steps-list.js';
import {drawerStatus} from '../renderer/drawer-status.js';

globalThis.window ??= globalThis;   // required-count.js is a content script: it puts its function on window
await import('../../extension/required-count.js');

test('scenario A98: the panel, the app\'s steps and the drawer say one N of M for a form with a filled CV upload and one question open', () => {
  // The page: 6 required questions filled, one open, a required CV upload holding the file, and one optional field with a value.
  const rows = [...Array.from({length: 6}, () => ({required: true, filled: true, type: 'text'})), {required: true, filled: false, type: 'text'},
    {required: true, filled: true, type: 'file'}, {required: false, filled: true, type: 'text'}];
  const count = globalThis.window.__jobadabraRequiredCount(rows);
  assert.deepEqual([count.total - count.left, count.total], [7, 8], 'the panel: 7 of 8, the CV counted');
  review._reset();
  review.report([{id: 's1', url: 'https://jobs.example.test/apply/1', company: 'Nimbus Labs', startedAt: '2026-12-22T10:00:00Z'}],
    {url: 'https://jobs.example.test/apply/1', title: 'Apply', session: 's1', left: 1, total: 9, watch: [], count: {total: count.total, left: count.left}});
  const state = review.allStates()[0];
  assert.ok(sessionSteps({status: 'done'}, state).some(step => step.text === 'Filled 7 of 8'), 'the steps say the panel\'s count');
  const band = drawerStatus({background: {state: 'filling', restored: true}, card: {kind: 'filling'}, facts: {fields: 9, filled: 8}, count: oneCount(state)});
  assert.equal(band.text, 'Putting back your answers, 7 of 8', 'the drawer says it too, not the page\'s 8 of 9');
});
