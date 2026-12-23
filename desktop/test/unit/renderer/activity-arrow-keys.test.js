// ↑/↓ in Recent activity open the neighbouring run (renderer/pages/activity.js), skipping runs that only wait.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {activitySource} from '../../activity-source.js';

const source = activitySource();

test('Recent activity handles ArrowUp/ArrowDown from the current row, not from the focus, and skips queued rows', () => {
  const block = source.slice(source.indexOf("document.addEventListener('keydown', event => {\n    if (event.key !== 'ArrowDown'"));
  assert.match(block, /ArrowDown/); assert.match(block, /ArrowUp/);
  assert.match(block, /:not\(\[data-state="queued"\]\)/);
  assert.match(block, /classList\.contains\('current'\)/);
  assert.match(block, /\$\('activity-panel'\)\.hidden/);
  assert.match(block, /input, textarea, select/);   // typing keeps its own arrows
});

test('the Recent activity row builder returns its button (a missing return drew "undefined" rows, 6 Oct 2026)', async () => {
  (await import('../../tiny-dom.js')).install();
  const {runRow} = await import('../../../renderer/pages/activity-row.js');
  const run = {id: 1, kind: 'mail', ok: true, result: '3 updates', startedAt: '2026-12-23T10:00:00Z', endedAt: '2026-12-23T10:01:00Z'}, opened = [];
  const row = runRow(run, {words: {what: '3 updates', task: 'Gmail check', where: ''}, iconName: 'mail', kindName: 'Gmail check', current: true, open: one => opened.push(one), remove: () => {}});
  assert.equal(row.tagName, 'BUTTON');
  assert.equal(row.dataset.state, 'ok');
  assert.ok(row.textContent.indexOf('3 updates') < row.textContent.indexOf('Gmail check'), 'what came of it is said first');
  row.click();
  assert.deepEqual(opened, [run], 'a click opens this run');
});
