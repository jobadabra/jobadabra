// Jobs → a job's page (pages/job-panel.js): every way into a job's sections reaches the panel when there is no Notion page, and ⌘K lists it.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('the rejection chip and "View rejection review" open the job page, on every store', () => {
  const rows = read('pages/jobs-render.js');
  // Owner, 3 Dec 2026: "Remove all link to Notion. Every data should be seen in the app. Even if the store is Notion."
  assert.match(rows, /const openPage = tab => openJobPanel\(job, tab\);/);
  assert.doesNotMatch(rows, /openNotion/, 'the Jobs list opens no Notion page');
  assert.doesNotMatch(rows, /kitLabel\(job\.kit_state\)/);
  assert.equal((rows.match(/\(\) => openPage\('review'\)/g) || []).length, 2, 'the chip and the menu item');
  // No section entry point is gated on a Notion page any more (the store on this Mac has none).
  assert.doesNotMatch(rows, /if \(job\.kit && job\.notion_url\)|job\.rejection && job\.notion_url/);
  assert.match(rows, /label: 'Open job page', run: \(\) => openJobPanel\(job\)/);
});

test('⌘K lists every tracked job\'s page; the panel and its markup exist', () => {
  assert.match(read('pages/nav.js'), /`Open job page: \$\{job\.title\} · \$\{job\.company\}`/);
  const html = read('index.html');
  assert.match(html, /<div class="job-drawer-layer" id="job-drawer-layer" hidden>\s*<div class="job-drawer-backdrop" id="job-drawer-backdrop"><\/div>\s*<aside class="job-drawer" id="job-panel"/);
  assert.doesNotMatch(read('pages/job-panel.js'), /openNotion/, 'owner, 3 Dec 2026: the panel has no "Open in Notion"');
});
