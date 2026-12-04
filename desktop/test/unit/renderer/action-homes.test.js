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
