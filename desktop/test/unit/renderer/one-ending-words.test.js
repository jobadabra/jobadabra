// A281 (23 Dec 2026, 0.9.107), the screen half: the bar's sentence for a search ended at its 3 minutes is the one its card and its pop-up say, also when its saved row was closed as lost.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {merge} from '../../../lib/run-history.js';

const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the pages start timers at import: they must not hold the test open
install();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => { let node = found(id); if (!node) { node = doc.createElement('div'); node.id = id; doc.body.append(node); } return node; };
globalThis.window.dispatchEvent = () => true;
globalThis.Event ??= class { constructor(type) { this.type = type; } };
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});
const {outcome} = await import('../../../renderer/pages/activity-basics.js');

test('the owner\'s run: one sentence, about the time limit, and never "nothing was heard from it"', () => {
  const link = 'store:cron_runs/1', times = {startedAt: '2026-12-23T14:37:00Z', endedAt: '2026-12-23T14:40:38Z'};
  const row = {id: 1, notionUrl: link, kind: 'search', ok: false, result: 'Stopped without finishing: nothing was heard from it after 12/23/2026, 10:37:00 PM.', ...times};
  const local = {id: 1, notionUrl: link, kind: 'search', ok: true, endedByTime: true, log: ['Employers: read 78 of 608 sites in the time'], ...times};
  const said = added => outcome(merge([row], [{...local, new: added}]).runs[0]);
  assert.match(said(0), /78 of 608/);
  assert.doesNotMatch(said(0), /nothing was heard/);
  assert.match(said(3), /78 of 608.*3/, 'the jobs it did add are said too');
  assert.match(outcome(merge([row], []).runs[0]), /nothing was heard/, 'a run this Mac has no record of keeps the row\'s words');
});
