// Actions keyed on a Notion page, on a store without pages (9 Oct 2026 sweep): each falls back to the app's own view instead of doing
// nothing or opening something else. Read from the source (these pages need a window); the parity scan covers the Notion side.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const read = file => readScreenSource(new URL(`../../../renderer/pages/${file}`, import.meta.url), 'utf8');

test('Interviews find their job by the store\'s id too', () => {
  // The matching itself is pure and tested on a SQLite-shaped list: test/unit/renderer/jobs-view-interview.test.js.
  assert.match(read('interview-lists.js'), /jobForPage = pageId => jobOfApplication\(jobList\(\), pageId\)/);
});

test('In conversation opens the job\'s page; a mail card\'s job and a ready prep kit open it too', () => {
  assert.match(read('jobs-talking.js'), /const open = \(\) => openJobPanel\(job\);/, 'owner, 3 Dec 2026: the job\'s page here on every store, never Notion');
  const mail = read('activity-mail.js');
  // Owner, 3 Dec 2026: "Remove all link to Notion. Every data should be seen in the app. Even if the store is Notion."
  assert.match(mail, /if \(kitReady\.has\(id\)\) return \{label: 'Open prep kit', run: \(\) => \(openView\('jobs'\), openJobPanel\(found, 'prep'\)\)\}/);
  assert.match(mail, /if \(found\.page_id\) \{ openView\('jobs'\); openJobPanel\(found\); \}/);
  assert.doesNotMatch(mail, /openNotion/, 'a mail line opens no Notion page');
});

test('Focus: a ready prep kit and a reply/booking item open the job\'s page without Notion', () => {
  const focus = read('focus.js');
  assert.match(focus, /run === 'open' \? \(\) => \(openView\('jobs'\), openJobPanel\(jobOf\(\), 'prep'\)\)/);
  assert.match(focus, /&& item\.job_url\) \{\n    actions\.append\(focusButton\('Open', 'primary', \(\) => \(openView\('jobs'\), openJobPanel\(jobOf\(\)\)\)\)\);/);
  assert.match(focus, /primary\.run === 'open' \? \(\) => \(openView\('jobs'\), openJobPanel\(/);
  assert.doesNotMatch(focus, /item\.notion_url|Notion ↗/, 'owner, 3 Dec 2026: Focus cards and history open no Notion page');
});

test('Focus\'s full funnel link opens Reports → Funnel without a Notion page; the prep dialog opens the kit on the job\'s page', () => {
  const focus = read('focus.js');
  assert.match(focus, /full\.textContent = 'Open in Reports';\n  show\(full, true\);/);
  assert.match(focus, /event\.preventDefault\(\);\n    openView\('reports'\); loadReports\('funnel'\);/);
  const prep = read('prep.js');
  assert.match(prep, /show\(\$\('prep-open'\), !!jobUrl\);/);
  assert.doesNotMatch(prep, /current\.notion_url/, 'owner, 3 Dec 2026: the kit opens on the job\'s page, never Notion');
  assert.match(prep, /openJobPanel\(\{url, title: current\.job, company: current\.company \|\| current\.via\}, 'prep'\)/);
  assert.match(read('activity-mail.js'), /notion_url: found\.notion_url, url: found\.url, badge: ''/);
});

test('Interviews, the calendar and practice moments open the review or the job\'s page here, never Notion', () => {
  // Owner, 3 Dec 2026: "Remove all link to Notion. Every data should be seen in the app. Even if the store is Notion." (3/4)
  const interviews = read('interviews.js');
  assert.match(interviews, /main\.addEventListener\('click', \(\) => openReview\(row\.id\)\);/);
  assert.match(interviews, /if \(ivInsight\?\.interviews\?\.some\(item => item\.id === id\)\) openReview\(id\);/);
  assert.match(interviews, /label: 'Open job page', run: \(\) => \{ openView\('jobs'\); openJobPanel\(job\); \}/);
  for (const file of ['interviews.js', 'interview-lists.js', 'interview-practice.js', 'calendar.js'])
    assert.doesNotMatch(read(file), /openNotion|openExternal\((?:url|draft\.pageUrl)\)/, `${file} opens no Notion page`);
  assert.match(read('interview-lists.js'), /if \(draft\.pageId && env\.openReview\)/);
  assert.match(read('activity-mail.js'), /const tracked = trackedJob\(interview\.company, interview\.title\);/);
  assert.doesNotMatch(read('activity-mail.js'), /applicationNotion/, 'the meeting card has no "Application in Notion ↗"');
});

test('no screen opens a Notion page: the window never calls openNotion (4/4)', async () => {
  // Owner, 3 Dec 2026: "Remove all link to Notion. Every data should be seen in the app. Even if the store is Notion."
  const fs = await import('node:fs');
  const root = new URL('../../../renderer/', import.meta.url);
  const files = fs.readdirSync(root, {recursive: true}).filter(name => /\.(js|html)$/.test(name));
  const calls = files.filter(name => /\bopenNotion\(/.test(fs.readFileSync(new URL(name, root), 'utf8')));
  assert.deepEqual(calls, [], 'a screen opens a Notion page again: show its data in the app instead');
});
