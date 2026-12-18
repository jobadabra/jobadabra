// Jobs list selection (owner, 4 Dec 2026: "Build list selection now", the Actions card "Tailor CV + cover letter for top N" moving beside the jobs): a box at
// each row's start, the shared sticky bar while any job is picked ("N selected · Tailor CV + cover letter · Clear"), and Tailor for selected running the
// tracked Tailor task on exactly those jobs. Pure part: renderer/job-pick.js; page: pages/jobs-pick.js; engine: lib/kit-handlers.js tailorTop(count, codes).
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_PICK, pickable, togglePick} from '../../../renderer/job-pick.js';
import {install} from '../../tiny-dom.js';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('the Jobs header and selection bar name the jobs each action applies to', () => {
  assert.match(read('index.html'), /id="apply-open"[^\n]*Apply to top matches…/);
  assert.match(read('pages/jobs-pick.js'), /Apply to selected jobs…[^\n]*id: 'jobs-pick-apply'/);
});

test('only a job with a code can be picked (tailoring needs it), and at most 10 at once', () => {
  assert.equal(pickable({code: 'a1', url: 'u'}), true);
  assert.equal(pickable({code: '', url: 'u'}), false);
  let picked = [];
  for (let i = 0; i < 12; i++) picked = togglePick(picked, `c${i}`);
  assert.equal(picked.length, MAX_PICK);
  assert.deepEqual(togglePick(['a', 'b'], 'a'), ['b'], 'a second tick unpicks');
});

test('the boxes show only in Select mode; its bar holds Tailor and Apply for exactly the ticked jobs, and Cancel (owner, 7 Dec 2026)', () => {
  const render = read('pages/jobs-render.js'), page = read('pages/jobs-pick.js'), html = read('index.html');
  assert.match(html, /<div class="list-right">[^\n]*id="jobs-select" aria-pressed="false"[^>]*>[^<]*<\/button><div class="density" id="jobs-mode"/, 'Select sits beside List/Board');
  assert.match(page, /if \(!selecting \|\| !pickable\(job\)\) return null;/, 'no box until Select is pressed');
  assert.match(render, /pickBox\(job, renderJobs\)/, 'every row gets its box in the mode');
  assert.match(render, /paintPickBar\(renderJobs, toastMessage\)/, 'the bar follows the list');
  assert.match(html, /id="jobs-pick-bar" class="foldbar jobs-pick-bar" hidden/, 'the shared sticky bar (components.css .foldbar)');
  assert.match(page, /bar\.replaceChildren\([^\n]*tailor, apply, cancel\)/, 'two actions and the way out');
  assert.match(page, /window\.pilot\.tailorTop\(codes\.length, codes\)/);
  assert.match(read('../lib/kit-handlers.js'), /ipcMain\.handle\('tailorTop', async \(_, count, codes\) =>[\s\S]{0,1600}apply\.pickChosen\(jobs, chosen\)/);
});

test('Apply to jobs… from the bar opens the same Apply dialog on exactly the ticked jobs, with no count to type', () => {
  const page = read('pages/jobs-pick.js'), dialog = read('pages/jobs-apply.js');
  assert.match(page, /new CustomEvent\('apply-picked', \{detail: codes\}\)/);
  assert.match(dialog, /document\.addEventListener\('apply-picked', event => openDialog\(event\.detail\)\)/);
  assert.match(dialog, /\$\('apply-intro'\)\.hidden = \$\('apply-n-row'\)\.hidden = !!chosen/);
  assert.match(dialog, /applyDialogStart\(\{count: n, jobCodes: chosen,/);
});

test('the selected batch lists the exact jobs and clears the list in the top matches picker', async t => {
  install();
  const interval = globalThis.setInterval;
  t.mock.method(globalThis, 'setInterval', (...args) => interval(...args).unref());
  const doc = globalThis.document, find = doc.getElementById;
  doc.getElementById = id => {
    const existing = find(id);
    if (existing) return existing;
    const node = doc.createElement('div');
    node.id = id;
    doc.body.append(node);
    return node;
  };
  const sent = [];
  globalThis.window.pilot = {state: async () => ({settings: {}}), onApplyProgress() {}, apply: async args => { sent.push(args); return {stopped: true}; }};
  const {shared} = await import('../../../renderer/pages/shared.js');
  const {wireApplyDialog} = await import('../../../renderer/pages/jobs-apply.js');
  shared.allJobs = [
    {code: 'a', title: 'Platform Engineer', company: 'Northwind'},
    {code: 'b', title: 'Site Reliability Engineer', company: 'Beacon'},
    {code: 'c', title: 'Cloud Engineer', company: 'Aster'},
  ];
  wireApplyDialog({startedApplying() {}, openJob() {}});
  doc.dispatchEvent(new CustomEvent('apply-picked', {detail: ['b', 'a']}));
  await new Promise(resolve => setImmediate(resolve));
  const list = doc.getElementById('apply-picked-jobs');
  assert.equal(list.hidden, false);
  const rows = [...list.querySelectorAll('.review-item')].map(row => [row.querySelector('b').textContent, row.querySelector('.review-source').textContent]);
  assert.deepEqual(rows, [['Site Reliability Engineer', 'Beacon'], ['Platform Engineer', 'Northwind']]);
  assert.equal(doc.getElementById('apply-n-row').hidden, true);
  await doc.getElementById('apply-go').listeners.click[0]({preventDefault() {}});
  assert.deepEqual(sent.map(({jobCodes}) => jobCodes), [['b', 'a']]);

  await doc.getElementById('apply-open').listeners.click[0]();
  assert.equal(list.hidden, true);
  assert.equal(list.textContent, '');
  assert.equal(doc.getElementById('apply-n-row').hidden, false);
  doc.getElementById('apply-dialog').close();

  doc.dispatchEvent(new CustomEvent('apply-picked', {detail: ['gone']}));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(list.textContent, 'Job details unavailable');
  assert.equal(doc.getElementById('apply-n-row').hidden, true, 'a missing selection never turns into a top-matches batch');
});

// Why (19 Dec 2026, owner: "It should be positioned fixed to the bottom. It should have a bit different background"): the bar sits on the scroll edge in Select mode's tint, not on the rows' --surface; Esc leaves the mode like Cancel.
test('the selection bar floats at the bottom with the dock look, and Esc leaves Select mode', () => {
  const css = read('jobs-pick.css'), page = read('pages/jobs-pick.js');
  assert.match(css, /\.jobs-pick-bar \{ bottom: calc\(-20px - var\(--sessions-height, 0px\)\); background: var\(--signal-soft\);[^}]*box-shadow: var\(--shadow-up\);/, 'on the scroll edge above the sessions dock, in Select mode\'s tint');
  assert.match(page, /event\.key !== 'Escape' \|\| !selecting[\s\S]{0,260}leave\(redraw\);/, 'Esc leaves the mode, not inside a dialog or a field');
  // Why (19 Dec 2026, Codex and Claude review on #4919): Esc that closes any open drawer (job, Application sessions, review, notices: all .job-drawer-layer) keeps the jobs being picked.
  assert.match(page, /event\.key !== 'Escape'[^\n]*document\.querySelector\('\.job-drawer-layer:not\(\[hidden\]\)'\)/, 'Esc closing any drawer keeps the selection');
});
