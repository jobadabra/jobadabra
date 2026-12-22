/* global document */
// The Applying tab comes back after a refresh, and is still the kept one once the app is started again, in the real window (A210). Every tab and the rules: test/unit/renderer/applying-tab-kept.test.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-tab-'));
after(() => fs.rmSync(data, {recursive: true, force: true}));
const press = async kit => { await kit.go('sessions'); document.querySelector('[data-applying-tab="sent"]').click(); return true; };
// Read without the menu's Applying button: that one opens the application that needs the person most, on its own tab (nav.js bestSession).
const refreshed = async kit => {
  await kit.until(() => document.querySelector('.view[data-view="sessions"]:not([hidden])'), 'Applying shown again by itself');
  return document.querySelector('[data-applying-tab][aria-selected="true"]').dataset.applyingTab;
};
const restarted = kit => kit.until(() => document.querySelector('[data-applying-tab][aria-selected="true"]')?.dataset.applyingTab, 'a selected tab');

test('Sent is still open after a refresh, and after a restart', {skip: needsElectron.skip}, () => {
  for (const file of fs.readdirSync(new URL('../../demo', import.meta.url))) fs.copyFileSync(new URL(`../../demo/${file}`, import.meta.url), path.join(data, file));
  const env = {JOBADABRA_USER_DATA: data};
  assert.equal(probeWindow({script: press, after: refreshed, env}).result, 'sent', 'after a refresh');
  assert.equal(probeWindow({script: restarted, env}).result, 'sent', 'after a restart');
});
