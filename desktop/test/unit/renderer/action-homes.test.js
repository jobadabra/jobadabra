// Each Actions task beside what it produces (owner, 4 Dec 2026: "we don't want to remove any functionality built ... even better, move in another place";
// plan docs/superpowers/plans/2026-12-04-hide-actions.md): Check Gmail & Calendar as "Check now" by Focus's Up next, Find jobs using your browser and
// Read this board in the ⋯ beside Jobs' Find jobs, and a task's answer said where it was pressed (a toast) when Actions is not on screen.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
const html = read('index.html'), actions = read('pages/actions.js');
const view = name => { const start = html.indexOf(`<div class="view" data-view="${name}"`); return html.slice(start, html.indexOf('<div class="view"', start + 1)); };

test('Check Gmail & Calendar: "Check now" in the Up next head, the same Gmail command as the Actions card, kept off while a check runs', () => {
  const head = view('focus').match(/<div class="focus-card-head"><h2 id="focus-up-title"[\s\S]*?<\/div>/)[0];
  assert.match(head, /<button[^>]*id="focus-mail-check"[^>]*>Check now</, 'the button sits in the Up next head');
  assert.match(actions, /\$\('focus-mail-check'\)\.addEventListener\('click', \(\) => runCommand\('mail', \$\('focus-mail-check'\)\)\)/);
  assert.match(read('pages/activity-basics.js'), /\['mail', '#check-mail', '#focus-mail-check'\]/, 'off and "queued" while a Gmail check runs or waits (syncRunButtons)');
});

test('Find jobs using your browser and Read this board: the ⋯ beside Jobs\' Find jobs opens a menu that presses their own Run', () => {
  const head = view('jobs').match(/<div class="head-actions">[\s\S]*?<\/div>/)[0];
  assert.ok(head.indexOf('id="refresh"') < head.indexOf('id="find-more"'), 'the ▾ right after Find jobs');
  assert.match(head, /id="find-more"[^>]*aria-haspopup="menu"/);
  assert.match(actions, /openMenu\(\$\('find-more'\), \[[\s\S]{0,300}\$\('visits-run'\)\.click\(\)[\s\S]{0,300}\$\('board-run'\)\.click\(\)/, 'each row presses the task\'s own Run (its dialog, its hold, its ⌘K entry)');
  // A held Run ignores a click: its row says it is off too (Gitar on #4513).
  assert.match(actions, /run: \(\) => \$\('visits-run'\)\.click\(\), disabled: \$\('visits-run'\)\.disabled/);
  assert.match(actions, /run: \(\) => \$\('board-run'\)\.click\(\), disabled: \$\('board-run'\)\.disabled/);
});

// Why (owner, 8 Dec 2026: "Move Add, Check apply readiness and Export into the ••• menu. The toolbar becomes search, filter, sort").
test('the ••• beside Find jobs also holds Add, Check apply readiness and Export, each pressing its own opener; ⌘K keeps each', () => {
  assert.match(view('jobs'), /id="find-more"[^>]*title="More"/, 'no longer only ways to find jobs');
  assert.match(actions, /openMenu\(\$\('find-more'\), \[[\s\S]*'-'[\s\S]*\$\('add-open'\)\.click\(\)[\s\S]*\$\('triage-open'\)\.click\(\)[\s\S]*openExportMenu\(\$\('find-more'\)\)/);
  const nav = read('pages/nav.js');
  for (const id of ['add-open', 'triage-open']) assert.match(nav, new RegExp(`\\['${id}', `), `${id} has its own ⌘K entry`);
  assert.match(nav, /openExportMenu\(\$\('find-more'\)\)/, 'Export from ⌘K opens its menu where it now lives');
});

// Why (owner, 15 Dec 2026, "Yes, both"): a board is added where jobs are found too, in the one dialog of Settings; "+ Add" said nothing of what it adds.
test('the ••• beside Find jobs adds a job board through Settings\' own dialog, and its Add says "Add a job"', () => {
  assert.match(actions, /import \{openBoard\} from '\.\/employers-board\.js'/, 'the same dialog, not a copy');
  assert.match(actions, /\$\('board-run'\)\.disabled\},\s*(?:\/\/[^\n]*\n\s*)?\{label: 'Add a job board…', icon: 'globe', run: \(\) => openBoard\(\)\}, '-'/, 'right under Read this board');
  // Review of #4771: opened from Jobs, nothing said the board was added; the dialog says it, wherever it was opened.
  assert.match(read('pages/employers-board.js'), /box\.close\(\);\s*settingSaved\(\{body: [^\n]*added\.name/);
  assert.match(actions, /\{label: 'Add a job', icon: 'plus'[^\n]*\$\('add-open'\)\.click\(\)/);
});

test('a task\'s answer is said where it was pressed: on Actions its box, elsewhere a toast', () => {
  assert.match(actions, /export function answer\(text\) \{[\s\S]{0,400}data-view="actions"[\s\S]{0,200}toastMessage\(/);
});

// A Focus suggestion says its own "did not start" toast: the task's answer is quiet there, so a refusal is said once (Gitar on #4513).
test('a refusal from a Focus suggestion is one toast, not two', () => {
  const focus = read('pages/focus-suggestions.js');
  assert.match(focus, /started\([^\n]*await runCommand\('weekly', null, \{quiet: true\}\)\)/);
  assert.match(focus, /started\([^\n]*await startTailor\(\{quiet: true\}\)\)/);
  assert.match(actions, /if \(!quiet\) answer\(text\);[^\n]*\n  return \{text\};\n\}\n\/\*\*/, 'runCommand answers only when not quiet');
  assert.equal(actions.match(/if \(!quiet\) answer\(text\)/g).length, 2, 'runCommand and startTailor');
});

// 4/4 (owner, 4 Dec 2026: "hide/remove the Actions menu item and screen"; "we don't want to remove any functionality built"): the menu item and the
// page stay in the code, marked data-retired and hidden; every old way to Actions (a notification, a remembered page, back) lands on Reports → Run history.
test('Actions is hidden, not deleted: its menu item and page are retired, and the old name opens Reports → Run history', async () => {
  const {reportsTabOf, settingsSectionOf} = await import('../../../renderer/moved-pages.js');
  assert.equal(reportsTabOf('actions'), 'runs');
  assert.equal(reportsTabOf('jobs'), '');
  assert.equal(settingsSectionOf('actions'), '', 'Actions is not a Settings section');
  assert.equal(settingsSectionOf('employers'), 'employers', 'Employers → Settings still works');
  assert.match(html, /<button class="nav" data-view="actions" hidden data-retired>/);
  assert.match(html, /<div class="view" data-view="actions" data-retired hidden>/);
  const nav = read('pages/nav.js');
  assert.match(nav, /const tab = reportsTabOf\(name\);[^\n]*\n\s+if \(tab\) \{ document\.dispatchEvent\(new CustomEvent\('reports-pick-tab', \{detail: tab\}\)\); return openPage\('reports', options\); \}/);
});

test('each Actions task\'s ⌘K entry brings you to its new home; nothing on the retired page is listed', async () => {
  const {TASK_HOMES} = await import('../../../renderer/moved-pages.js');
  assert.deepEqual(Object.keys(TASK_HOMES).sort(), ['mail', 'run', 'tailor', 'visits']);
  for (const [task, {view: page, id}] of Object.entries(TASK_HOMES)) assert.ok(view(page).includes(`id="${id}"`), `${task}: #${id} is not on ${page}`);
  const nav = read('pages/nav.js');
  assert.equal(nav.match(/openView\('actions'\)/g), null, '⌘K never opens the retired page');
  assert.match(nav, /document\.querySelectorAll\('\.nav:not\(\[data-retired\]\)'\)\.forEach\(nav => add\('Go to'/);
  assert.match(nav, /'\.view:not\(\[data-view="settings"\]\):not\(\[data-retired\]\) button\[id\]'/);
  assert.match(nav, /'\.view:not\(\[data-view="settings"\]\):not\(\[data-retired\]\) :is\(h2, h3, h4\)'/);
});

test('nothing else opens Actions: Get started\'s Tailor opens Jobs in Select mode', () => {
  const onboarding = read('pages/focus-onboarding.js');
  assert.doesNotMatch(onboarding, /openView\('actions'\)/);
  assert.match(onboarding, /tailor: \(\) => \{ openView\('jobs'\);[^\n]*\$\('jobs-select'\)/);
});
