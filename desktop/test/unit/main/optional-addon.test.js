// lib/optional-addon.js: a big download (Jobadabra's browser, LibreOffice) is named by the quit question while it runs, and one that a quit cut off starts again at the next start.
// Why (14 Dec 2026, owner): "I quit the app during download. It should have stopped with a prompt. Now, when reopening the app, the download did not finish. It should pop up again."
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {backgroundBrowserAddon, onBrowserReady} from '../../../lib/background-browser-download.js';
import * as critical from '../../../lib/critical.js';
import {officeAddon} from '../../../lib/office-addon.js';
import {rowsOf} from '../../../lib/quit-popup-handlers.js';

const PARTS = [['Jobadabra\'s browser', backgroundBrowserAddon, 'Downloading Jobadabra\'s browser'], ['LibreOffice', officeAddon, 'Downloading LibreOffice']];
const folder = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-addon-')); t.after(() => fs.rmSync(root, {recursive: true, force: true})); return {root, path: name => path.join(root, name)}; };
/** An install that goes on until `finish()` or Cancel; `there` says whether the part is in place. */
function slow() {
  const it = {calls: 0, there: false, finish: null, work: null};
  it.find = () => (it.there ? '/the/part' : null);
  it.install = (_dir, {signal, work}) => { it.calls++; it.work = work; return new Promise((resolve, reject) => {
    it.finish = () => { it.there = true; resolve('/the/part'); }; it.fail = () => reject(new Error('offline'));
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  }); };
  return it;
}

for (const [name, make, label] of PARTS) {
  test(`${name}: quitting while it downloads asks first and says that it starts again next time`, async t => {
    const part = slow(), addon = make(folder(t), part), run = addon.start();
    assert.deepEqual(critical.labels(), [label]);
    const [row] = rowsOf({important: critical.labels(), taskName: () => '', label: () => ''});
    assert.equal(row.title, label);
    assert.match(row.note, /starts again the next time you open Jobadabra/);
    assert.equal(row.waits, true);
    part.finish(); await run;
    assert.deepEqual(critical.labels(), []);
  });

  test(`${name}: quit mid-download → the next start downloads it again by itself, once, and says why`, async t => {
    const storage = folder(t), before = slow();
    make(storage, before).start();   // the app is gone here: this download never ends
    fs.writeFileSync(path.join(before.work, 'half.zip'), 'half');
    const part = slow(), addon = make(storage, part);
    assert.notEqual(addon.state().step, 'ready', 'a half file is never the part');
    const run = addon.resume();
    assert.equal(part.calls, 1);
    assert.equal(addon.state().resumed, true);
    assert.ok(!fs.existsSync(path.join(part.work, 'half.zip')), 'the half file is gone');
    part.finish(); await run;
    assert.equal(addon.state().step, 'ready');
    assert.equal(fs.existsSync(part.work), false);
    const after = slow(); after.there = true;
    assert.equal(make(storage, after).resume(), null);
    assert.equal(after.calls, 0);
    before.fail(); await new Promise(resolve => setImmediate(resolve));
  });

  test(`${name}: nothing starts by itself when it was never asked for, or after the person's Cancel`, async t => {
    const storage = folder(t), part = slow();
    assert.equal(make(storage, part).resume(), null);
    const addon = make(storage, part), run = addon.start();
    addon.cancel(); await run;
    assert.equal(make(storage, part).resume(), null);
    assert.equal(part.calls, 1);
  });

  test(`${name}: a download that failed is tried again at the next start, until the person says no`, async t => {
    const storage = folder(t), part = slow(), addon = make(storage, part), run = addon.start();
    part.fail(); await run;
    assert.ok(critical.failedSince(0).includes(label), '"Quit when done" stays open and says so');
    const next = make(storage, part), again = next.resume();
    assert.ok(again); part.fail(); await again;
    next.cancel();   // "Not now" on the failed download
    assert.equal(make(storage, part).resume(), null);
  });
}

test('a Cancel is no failure for "Quit when done"', async t => {
  const since = Date.now() + 1, part = slow();
  await new Promise(resolve => setTimeout(resolve, 5));
  const addon = backgroundBrowserAddon(folder(t), part), run = addon.start();
  addon.cancel(); await run;
  assert.deepEqual(critical.failedSince(since), []);
});

test('Re-download gets a fresh copy while one is there; a press that waits for the browser waits for it', async t => {
  let heard = 0; const stop = onBrowserReady(() => { heard++; }); t.after(stop);
  const part = slow(); part.there = true;
  const addon = backgroundBrowserAddon(folder(t), part);
  assert.equal(await addon.start(), '/the/part');
  assert.equal(part.calls, 0);
  const run = addon.start({again: true});
  assert.equal(part.calls, 1);
  assert.equal(addon.state().step, 'download');
  assert.equal(addon.start(), run);
  part.finish(); await run;
  assert.equal(addon.state().step, 'ready');
  assert.equal(heard, 0, 'no run waited for it');
});

test('a scheduled run that waited hears of a download that the next start finished', async t => {
  let heard = 0; const stop = onBrowserReady(() => { heard++; }); t.after(stop);
  const storage = folder(t), before = slow(); backgroundBrowserAddon(storage, before).start();
  const part = slow(), run = backgroundBrowserAddon(storage, part).resume();
  part.finish(); await run;
  assert.equal(heard, 1);
  before.fail(); await new Promise(resolve => setImmediate(resolve));
});
