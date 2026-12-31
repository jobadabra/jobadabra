// A dropped click in the live preview is reported with why it was dropped, never as an unnamed "other".
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanProblem} from '../../../lib/problem-report.js';

test('every reason the live preview drops a click for keeps its name in the report', () => {
  // ready-fill/live.mjs movedSince, renderer/pages/live-stage.js and lib/live-view-handlers.js give these
  for (const code of ['picture-unsettled', 'page-unread', 'page-changed', 'page-scrolled', 'picture-moved', 'no-view']) {
    assert.equal(cleanProblem({key: 's', signal: 'state', check: 'live-clicks-dropped', code})?.code, code);
  }
});
