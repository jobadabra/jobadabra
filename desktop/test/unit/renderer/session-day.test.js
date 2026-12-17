// "Did you send this application?" starts its "Sent on" day on the day the form was opened (owner, 17 Dec 2026, mockup state 5): a session's startedAt
// comes as an ISO time from the store and as ms from the app, and both give the same local day; no start gives '' (the row then offers today).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sessionDay} from '../../../renderer/session-time.js';

test('the opened day from an ISO time or ms, the same local day; nothing known gives nothing', () => {
  const opened = new Date(2026, 11, 15, 9, 30);
  assert.equal(sessionDay(opened.getTime()), '2026-12-15');
  assert.equal(sessionDay(opened.toISOString()), '2026-12-15');
  for (const none of [undefined, null, '', 'soon', 0, Number.NaN]) assert.equal(sessionDay(none), '', String(none));
});
