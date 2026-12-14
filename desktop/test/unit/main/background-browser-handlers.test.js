// lib/background-browser-handlers.js: the window's calls for Jobadabra's browser: its size once it is there, and no fresh copy put under a browser that is filling a form.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerBackgroundBrowserHandlers} from '../../../lib/background-browser-handlers.js';

function wire(t, {busy = false, step = 'ready', DEMO = false} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-browser-size-')), calls = {}, starts = [];
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.mkdirSync(path.join(dir, 'in')); fs.writeFileSync(path.join(dir, 'in', 'a'), 'x'.repeat(30)); fs.writeFileSync(path.join(dir, 'b'), 'x'.repeat(12));
  if (process.platform !== 'win32') fs.symlinkSync(path.join(dir, 'in'), path.join(dir, 'Current'));   // a Mac framework's second name for one copy
  registerBackgroundBrowserHandlers({ipcMain: {handle: (name, fn) => { calls[name] = fn; }}, dir, busy: () => busy, DEMO, addon: {state: () => ({step}), start: options => starts.push(options), cancel: () => {}}});
  return {calls, starts};
}

test('the state says how large the browser is, only when it is there', t => {
  assert.deepEqual(wire(t).calls.backgroundBrowserState(), {step: 'ready', size: 42});
  assert.deepEqual(wire(t, {step: 'none'}).calls.backgroundBrowserState(), {step: 'none'});
});

test('Re-download is refused while an application is being filled; a first Download never is; DEMO downloads nothing', t => {
  const busy = wire(t, {busy: true});
  assert.equal(busy.calls.backgroundBrowserStart({}, {again: true}).refused, 'busy');
  assert.deepEqual(busy.starts, []);
  busy.calls.backgroundBrowserStart({});
  const free = wire(t); free.calls.backgroundBrowserStart({}, {again: true});
  assert.deepEqual([busy.starts, free.starts], [[{again: false}], [{again: true}]]);
  const demo = wire(t, {DEMO: true}); demo.calls.backgroundBrowserStart({}, {again: true});
  assert.deepEqual(demo.starts, []);
});
