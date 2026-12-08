// Employers is a Settings section, "Employers & job boards", right after Automation (owner, 4 Dec 2026): not a sidebar page, every old way in opens the section.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {movedPageOf, settingsSectionOf} from '../../../renderer/moved-pages.js';
import {LOCKED, PROGRESSIVE} from '../../../renderer/menu-reveal.js';

const read = name => readScreenSource(new URL(`../../../renderer/${name}`, import.meta.url), 'utf8');

test('Employers is a Settings section after Automation, not a page of the sidebar', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /id="nav-employers"|class="view" data-view="employers"/);
  const menu = [...html.matchAll(/<button data-settings-go="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(menu.slice(0, 3), ['overview', 'automation', 'employers']);
  const section = html.split('data-settings-page="employers"')[1]?.split('data-settings-page=')[0] || '';
  for (const id of ['emp-stats', 'emp-refresh', 'emp-filter', 'emp-kind', 'emp-feed', 'emp-active', 'emp-message', 'emp-head', 'emp-rows', 'emp-empty']) assert.match(section, new RegExp(`id="${id}"`), id);
  assert.ok(!PROGRESSIVE.employers && !LOCKED.employers, 'neither the sidebar nor its More row lists it');
});

test('every old way in (a run card, ⌘K, a reload, back) opens the Settings section', () => {
  assert.equal(settingsSectionOf('employers'), 'employers');
  assert.equal(settingsSectionOf('jobs'), '');
  assert.equal(movedPageOf('employers'), 'employers');
  assert.equal(movedPageOf('automation'), '');
  const nav = read('pages/nav.js');
  assert.match(nav, /const moved = settingsSectionOf\(name\);\n\s+return moved \? openPage\('settings', \{\.\.\.options, section: moved\}\) : openPage\(name, options\);/);
  // #4502 review: a held move (Strategy's unsaved draft) retries with its section, and the section opens only once Settings shows.
  assert.match(nav, /const proceed = \(\) => \{ currentView = ''; openView\(name, \{fromHistory, section\}\); \};/);   // several guards per page since 8 Dec 2026 (the AI guard beside Profile's)
  assert.match(nav, /history = viewHistory\.visit\(history, movedPageOf\(section\) \|\| name\)/, 'back/forward keeps "employers"');
  assert.match(nav, /if \(section\) settingsPage\(section\);\n\s+else if \(leaving !== 'settings'\) settingsPage\('overview'\);/);
});

test('opening the section reads the table, behind the same Notion gate as before', () => {
  assert.match(read('pages/settings.js'), /onSettingsPage\[name\]\?\.\(\)/);
  assert.match(read('pages/nav.js'), /onSettingsPage\.employers = \(\) => \{ if \(!applyViewGate\('employers'/);
  assert.match(read('pages/notion-connect.js'), /\[data-settings-page="\$\{name\}"\]/);
  assert.match(read('components.css'), /\.settings-page\.notion-locked > :not\(\.notion-gate-host\)/);
});
