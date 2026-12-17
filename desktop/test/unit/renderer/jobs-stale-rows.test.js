// The Jobs rows redraw when Jobs opens after the sessions changed behind it (renderer/jobs-stale.js, used by renderer/pages/jobs-render.js).
// Coordinator 27's run of 17 Dec 2026 (07:04-07:07Z): Applying → drawer ⋯ → Cancel application; Jobs then still showed "View session" with no apply modes in ⋯
// until Focus and back. The session's removal redrew Jobs only while Jobs was the page shown, and opening Jobs shows its last rows as they were.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {createStaleRows} from '../../../renderer/jobs-stale.js';

test('a session change while Jobs is hidden redraws Jobs once when it opens; a change while it shows needs nothing more', () => {
  let shown = false, drawn = 0;
  const rows = createStaleRows({shown: () => shown, render: () => { drawn++; }});
  rows.sessionsChanged();           // the cancelled session left while the person was on Applying
  rows.pageOpened('focus');
  assert.equal(drawn, 0, 'another page: nothing drawn');
  shown = true;
  rows.pageOpened('jobs');
  assert.equal(drawn, 1, 'Jobs opens on fresh rows');
  rows.pageOpened('jobs');
  assert.equal(drawn, 1, 'once');
  rows.sessionsChanged();           // a change while Jobs shows: its own redraw (session-log.js) already ran
  rows.pageOpened('jobs');
  assert.equal(drawn, 1);
});

test('the Jobs page wires it to the session list and to opening a page, and loads it', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pages/jobs-stale-rows.js', import.meta.url), 'utf8');
  assert.match(source, /addEventListener\('sessions-loaded', \(\) => staleRows\.sessionsChanged\(\)\)/);
  assert.match(source, /addEventListener\('page-opened', event => staleRows\.pageOpened\(event\.detail\)\)/);
  assert.match(fs.readFileSync(new URL('../../../renderer/pages/jobs.js', import.meta.url), 'utf8'), /import '\.\/jobs-stale-rows\.js';/);
});
