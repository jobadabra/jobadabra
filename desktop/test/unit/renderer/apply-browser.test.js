// Feedback of 14 Dec 2026 (0.9.52): "CV was tailored. Pressing the Apply automatically button fails to start." Jobadabra's browser was not downloaded; the pop-up said only "Apply did not start".
// Plays that press in the real Jobs row, its ⋯ menu's path and the Apply to jobs dialog: the browser is downloaded in a pop-up, then the same press goes on; nothing starts or is drafted before it.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {install} from '../../tiny-dom.js';

install();
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the pages' own clocks never keep this process open
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) {
    node = doc.createElement('div'); node.id = id; doc.body.append(node);
    if (id.startsWith('nav-')) { const dot = doc.createElement('span'); dot.className = 'nav-dot'; node.append(dot); }
  }
  return node;
};
const kept = new Map();   // the last batch's pick
globalThis.localStorage = {getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value))};
const $ = id => doc.getElementById(id);
const calls = [];
let browser = {step: 'none'};
globalThis.window.pilot = new Proxy({
  platform: 'darwin',
  backgroundBrowserState: async () => browser,
  backgroundBrowserStart: async () => { calls.push('download'); browser = {step: 'download', bytes: 0, total: 1}; return browser; },
  backgroundBrowserCancel: async () => { calls.push('cancel'); told({step: 'cancelled'}); return true; },
  applyReadiness: async () => { calls.push('readiness'); return {kit: {ok: true}, check: null}; },
  applyOne: async () => { calls.push('applyOne'); return {background: true, ok: true, message: '1 application queued in the background.'}; },
  apply: async () => { calls.push('apply'); return {ok: true, message: '2 queued'}; },
  jobs: async () => null,
}, {get: (all, key) => all[key] || (async () => null)});
const {shared} = await import('../../../renderer/pages/shared.js');
const {jobsState} = await import('../../../renderer/pages/jobs-state.js');
const {renderJobs} = await import('../../../renderer/pages/jobs-render.js');
const {createRowApply, wireRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
const {wireApplyDialog} = await import('../../../renderer/pages/jobs-apply.js');
const {rememberPick} = await import('../../../renderer/apply-dialog-model.js');
const {showBrowserProgress} = await import('../../../renderer/pages/browser-progress.js');
const {toastMessage, sayRefused} = await import('../../../renderer/pages/startup.js');
const told = event => { browser = event; showBrowserProgress(event); };   // what main says about the download
const dialog = $('apply-needs-dialog');
for (const one of [dialog, $('apply-dialog')]) Object.assign(one, {open: false, showModal() { this.open = true; }, close() { this.open = false; }});
$('apply-n').value = '2';
$('apply-n').reportValidity = () => true;
wireApplyDialog({startedApplying: () => {}, openJob: () => {}});
wireRowApply({startedApplying: () => {}, confirm: async () => '2026-12-14T00:00:00Z', toastMessage, sayRefused});
const job = {url: 'https://jobs.example.test/one', code: 'a1', title: 'Engineer', company: 'Acme', location: 'Berlin', work_mode: 'remote', stage: 'Kit ready', status: 'saved', kit: true, skills: []};
const settle = async () => { for (let i = 0; i < 12; i++) await turn(); };
const saved = mode => ({settings: {apply: {mode, chosenAt: '2026-12-01T00:00:00Z', ...(mode === 'auto' ? {autoConfirmedAt: '2026-12-01T00:00:00Z'} : {})}}});
const press = () => Promise.resolve($('jobs-body').querySelector('button.row-main').listeners.click[0]({}));
const click = id => $(id).listeners.click[0]({preventDefault() {}});

beforeEach(() => {
  calls.length = 0; dialog.open = false; told({step: 'none'});
  shared.state = saved('auto'); shared.allJobs = [job]; shared.openedInChrome.clear();
  jobsState.filters = ['saved']; jobsState.statFilter = null;
  $('sort-by').value = 'best'; $('filter-text').value = ''; $('toasts').replaceChildren();
  renderJobs();
});

test('the person\'s press: "Apply automatically" on a tailored job without the browser downloads it in a pop-up, then the same press starts the application', async () => {
  const done = press();
  await settle();
  assert.equal(dialog.open, true);
  assert.deepEqual(calls, ['download'], 'nothing is drafted, read or started before the browser');
  assert.match($('apply-needs-browser').textContent, /Getting Jobadabra's browser.*About 200 MB, only once\. Apply then starts by itself\./);
  assert.equal($('apply-needs-no').textContent, 'Cancel');
  assert.equal($('apply-needs-again').hidden, true);
  told({step: 'ready'});
  await done;
  assert.equal(dialog.open, false);
  assert.deepEqual(calls, ['download', 'readiness', 'applyOne']);
  assert.match($('toasts').textContent, /Applying started/);
  assert.doesNotMatch($('toasts').textContent, /did not start/);
});

test('Cancel and Escape stop the download and start nothing; the next press asks again', async () => {
  for (const leave of [() => click('apply-needs-no'), () => dialog.listeners.cancel[0]({preventDefault() {}})]) {
    calls.length = 0; told({step: 'none'});
    const done = press();
    await settle();
    leave();
    await done;
    assert.deepEqual(calls, ['download', 'cancel']);
    assert.equal(dialog.open, false);
  }
});

test('a download that failed says why, with Try again and Not now; Try again goes on to the application, Not now starts nothing', async () => {
  const done = press();
  await settle();
  told({step: 'failed', error: 'The download stopped.'});
  assert.match($('apply-needs-browser').textContent, /The download stopped\. Apply needs it to fill the form\./);
  assert.equal($('apply-needs-again').hidden, false);
  assert.equal($('apply-needs-no').textContent, 'Not now');
  click('apply-needs-again');
  await settle();
  told({step: 'ready'});
  await done;
  assert.deepEqual(calls, ['download', 'download', 'readiness', 'applyOne']);
  told({step: 'none'}); calls.length = 0;
  const left = press();
  await settle();
  told({step: 'failed', error: 'The download stopped.'});
  click('apply-needs-no');
  await left;
  assert.deepEqual(calls, ['download', 'cancel'], 'Not now also forgets the download: the next start does not bring it back');
});

test('a ⋯ menu pick of a hidden-browser mode waits for the browser too; Standard, and a browser that is there, ask nothing', async () => {
  shared.state = saved('check');
  const row = createRowApply(job, {rerender: () => {}});
  const done = row.start(null, {pick: {mode: 'fill'}});
  await settle();
  assert.deepEqual([dialog.open, calls.join()], [true, 'download']);
  told({step: 'ready'});
  await done;
  assert.deepEqual(calls, ['download', 'readiness', 'applyOne']);
  calls.length = 0;
  await row.start(null, {pick: {mode: 'fill'}});
  assert.deepEqual(calls, ['readiness', 'applyOne']);
  told({step: 'none'}); calls.length = 0;
  await row.start(null);
  assert.deepEqual(calls, ['readiness', 'applyOne'], 'Standard fills in Chrome');
});

test('Apply to jobs: the batch waits for the browser and then starts by itself; Cancel leaves its dialog open with nothing started', async () => {
  rememberPick('fill');
  click('apply-open');
  await settle();
  let done = click('apply-go');
  await settle();
  assert.deepEqual([dialog.open, calls.join()], [true, 'download']);
  click('apply-needs-no');
  await done;
  assert.deepEqual([calls.join(), $('apply-dialog').open], ['download,cancel', true]);
  calls.length = 0; told({step: 'none'});
  done = click('apply-go');
  await settle();
  told({step: 'ready'});
  await done;
  assert.deepEqual([calls.join(), $('apply-dialog').open], ['download,apply', false]);
});

// Owner, 14 Dec 2026: "when reopening the app, the download did not finish. It should pop up again."
test('a download that a quit had cut off brings its pop-up back at the next start: Hide leaves it running, Cancel ends it, and it closes when the browser is there', async () => {
  const {init} = await import('../../../renderer/pages/apply-browser.js');
  const going = {step: 'download', bytes: 50, total: 200, resumed: true};
  $('wizard').hidden = true;
  const start = async () => { told({step: 'none'}); calls.length = 0; init(); told(going); await settle(); assert.equal(dialog.open, true); };
  await start();
  assert.match($('apply-needs-browser').textContent, /You closed the app before the download was done, so it started again\./);
  assert.deepEqual([$('apply-needs-hide').hidden, $('apply-needs-no').textContent], [false, 'Cancel']);
  click('apply-needs-hide');
  assert.deepEqual([dialog.open, calls], [false, []]);
  told({...going, bytes: 60}); await settle();
  assert.equal(dialog.open, false, 'hidden stays hidden');
  await start(); click('apply-needs-no'); await settle();
  assert.deepEqual([dialog.open, calls], [false, ['cancel']]);
  await start(); told({step: 'failed', error: 'offline', resumed: true});
  assert.deepEqual([dialog.open, $('apply-needs-hide').hidden, $('apply-needs-again').hidden], [true, true, false]);
  click('apply-needs-no'); assert.equal(dialog.open, false);
  await start(); told({step: 'ready'}); assert.equal(dialog.open, false);
});
