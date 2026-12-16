// The owner's app quit mid-batch on 16 Dec 2026 without asking (coordinator 27, 17 Dec), registered by journeys.test.js: while a person's Apply batch prepares, a quit has
// work to ask about; the app closing then remembers it, and the next start says it once with Start again.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as critical from '../lib/critical.js';
import {createStorage} from '../lib/storage.js';

test('scenario: a quit while an Apply batch prepares has work to ask about, and the next start says the batch ended with the app', async () => {
  const {registerApplyHandlers} = await import('../lib/apply-handlers.js');
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-quit-batch-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({apply: {mode: 'check', chosenAt: '2026-12-16T19:00:00.000Z'}});
  const register = runner => {
    const handles = new Map();
    registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: async () => null, needsNotion: () => null, aiNeeded: () => null,
      claudeConsent: async () => true, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log: () => {}, here: process.cwd(), storage, toWindow: () => {}, track: () => {}, shell: {},
      prepareKitFor: async () => null, startClaude: async () => ({ok: true}), getRecipeReporter: () => null, cloud: {}, applyRunner: runner});
    return handles;
  };
  let release;
  const preparing = new Promise(resolve => { release = resolve; });
  const first = register({start: async () => { await preparing; return {ok: true, outcomes: []}; }, applyOne: async () => ({ok: true})});
  const batch = first.get('apply')(null, {mode: 'settings', pick: 'check', n: 3});
  for (let i = 0; i < 20 && !critical.labels().length; i++) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(critical.labels(), ['Preparing your Apply batch'], 'a quit now asks before cutting it off');
  assert.equal(JSON.parse(fs.readFileSync(storage.path('apply-batch-open.json'), 'utf8')).asked, 3, 'remembered while it prepares, outside Settings');
  assert.equal(storage.settings().applyBatchOpen, undefined, 'a batch writes nothing to Settings');
  const next = register({start: async () => ({ok: true}), applyOne: async () => ({ok: true})});   // the app quit and started again
  const said = await next.get('applyBatchState')();
  assert.deepEqual([said?.state, said?.asked], ['ended', 3], 'the next start says the batch ended with the app');
  assert.equal(await next.get('applyBatchForget')(), true, 'Start again opened the Apply dialog: the card goes');
  release(); await batch;
});
