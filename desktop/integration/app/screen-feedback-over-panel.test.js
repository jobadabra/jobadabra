/* global document, getComputedStyle, window, KeyboardEvent, MouseEvent, PointerEvent */
// Send feedback opens on top of what is open and closing it comes back there, and a run on screen travels with it (id and log). Layer 2, the demo window.
// Why (14 Dec 2026, a user on 0.9.55, in Romanian: "I can't send feedback … once I press the feedback button, the window with the logs closes"): a press on the menu's button
// counted as a press outside the run panel. Plays a real press (pointerdown, then click): a bare click() never closed the panel, which is why no test saw it.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = Date.now();
const iso = minutes => new Date(NOW - minutes * 60000).toISOString();
const RUN = {id: NOW, kind: 'search', trigger: 'you', where: 'mac', ok: true, warned: true, startedAt: iso(4), endedAt: iso(1), summary: 'Re-scored 0 jobs',
  log: ['Skipped job 695: CliError: the demo tool gave no answer', 'key sk-ant-api03-FAKEFAKEFAKEFAKEFAKE1234567890', 'Scored 0 of 60 jobs']};
let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({files: {'runs.json': [RUN]}, timeout: 180000, script: async kit => {
    const $ = id => document.getElementById(id);
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    const press = node => { node.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); node.click(); };
    const dialog = $('app-feedback-dialog');
    // Escape as a person presses it: the key reaches the page first, then the browser closes the dialog on top.
    const escape = () => { const on = document.activeElement?.closest('dialog[open]') || document.querySelector('dialog[open]'); (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); on?.close(); };
    const opened = what => kit.until(() => dialog.open, `the feedback window over ${what}`);
    const over = async (id, what) => {
      press($('nav-feedback'));
      await opened(what);
      const during = !$(id).hidden;
      escape();
      const after = !$(id).hidden;
      escape();   // with nothing on top, Escape closes the panel as before
      return {during, after, closedByItsOwn: $(id).hidden};
    };
    const out = {};
    await kit.until(() => window.__activity && $('activity-toggle'), 'the activity bar');
    $('activity-toggle').click();
    await kit.until(() => !$('activity-panel').hidden && $('log').textContent.includes('Scored 0 of 60'), 'the run panel with its log');
    press($('nav-feedback'));
    await opened('the run panel');
    out.sent = $('app-feedback-logs').textContent;
    dialog.close();
    out.run = await over('activity-panel', 'the run panel');
    press($('nav-feedback'));
    await opened('no panel');
    out.without = $('app-feedback-logs').textContent;
    dialog.close();
    $('activity-toggle').click();
    press($('palette-hint'));
    out.palette = !$('activity-panel').hidden;
    $('palette')?.close();
    document.querySelector('main').dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
    out.outside = $('activity-panel').hidden;
    $('nav-notices').click();
    out.notices = await over('notices-layer', 'the notifications');
    await kit.go('jobs');
    (await kit.until(() => document.querySelector('.job-row .job-title, .job-row'), 'a job row')).click();
    await kit.until(() => !$('job-drawer-layer').hidden, 'the job drawer');
    out.job = await over('job-drawer-layer', 'the job drawer');
    escape();
    // A modal dialog makes the menu inert: a person's press on the dimmed button reaches the page as a press on the dialog's backdrop, at the button's place.
    const add = $('import-dialog');
    $('import-open').click();
    await kit.until(() => add.open, 'the Add a job dialog');
    $('import-url').value = 'not a link';
    $('import-go').click();
    const said = await kit.until(() => $('import-message').textContent.trim(), 'the dialog to say what is wrong');
    // Where a real press lands (seen with real mouse input, 14 Dec 2026): on the page's root through the hole cut for the button, on the dialog anywhere else on its backdrop.
    const pressAt = (target, {x, y}) => { for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) target.dispatchEvent(new MouseEvent(type, {bubbles: true, cancelable: true, clientX: x, clientY: y})); };
    const box = $('nav-feedback').getBoundingClientRect();
    const hole = dialog => getComputedStyle(dialog, '::backdrop').clipPath.startsWith('path(');
    const bright = hole(add);
    pressAt(document.documentElement, {x: box.left + box.width / 2, y: box.top + box.height / 2});
    const at = {add: add.open};
    await opened('Add a job');
    const logs = $('app-feedback-logs').textContent;
    escape();
    out.add = {during: at.add, after: add.open, kept: $('import-message').textContent.trim() === said, sent: logs.includes('== The dialog on screen ==') && logs.includes(`says: ${said}`), typed: logs.includes('not a link'), bright, ownDims: !hole(dialog)};
    pressAt(add, {x: box.left + box.width / 2, y: 2});
    out.addOutside = add.open;
    return out;
  }}).result;
});

const KEPT = {during: true, after: true, closedByItsOwn: true};
for (const [name, what] of [['run', 'the run panel'], ['notices', 'the notifications'], ['job', 'a job']]) {
  test(`Send feedback opens over ${what}, Escape comes back to it, and the next Escape closes it`, live, () => assert.deepEqual(seen[name], KEPT));
}
test('the search button of the menu keeps the run panel too; a press on the page still closes it', live, () => assert.deepEqual([seen.palette, seen.outside], [true, true]));
test('Send feedback opens over Add a job with its error, carries what the dialog says but not what was typed, and comes back to it; a press elsewhere outside still closes it', live, () => {
  assert.deepEqual(seen.add, {during: true, after: true, kept: true, sent: true, typed: false, bright: true, ownDims: true});
  assert.equal(seen.addOutside, false);
});
test('feedback from the run panel carries that run, with its log and no key; without the panel it carries none', live, () => {
  assert.match(seen.sent, new RegExp(`== The run on screen ==\\nid: ${NOW}\\nkind: search`));
  assert.match(seen.sent, /Skipped job 695: CliError: the demo tool gave no answer/);
  assert.ok(!seen.sent.includes('sk-ant-api03'), 'the redactor ran over the run log');
  assert.ok(!seen.without.includes('The run on screen'));
});
