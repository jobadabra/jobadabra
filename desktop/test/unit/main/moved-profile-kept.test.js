// A Profile that came from a move to our servers is not rearranged by itself: no line sorted, moved or concluded, and no AI asked to do it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {cacheFolder} from '../../../lib/store/server.js';
import {registerDetailsFactsHandlers} from '../../../lib/details-facts-handlers.js';
import {judgeNew} from '../../../lib/details-review.js';
import {profileTexts} from '../../../lib/strategy-settings.js';

// Made up, shaped like a move's result: facts in the answers and under a goal, a Nationality with no US row.
const PROFILE = '## 🎯 What I want\n- Earliest start date: 1 March 2027\n\n## 🛂 Work eligibility\n- Nationality: Norway\n- EU / EEA + Switzerland: yes, freely\n';
const ANSWERS = '## Common questions\n- What is your notice period?: 2 months\n- Are you authorised to work in the UK?: No, I need sponsorship\n';

function moved() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-kept-')), {encrypt: value => value, decrypt: value => value});
  storage.saveSettings({store: 'server', telemetry: false, profileMovedAt: '2026-11-01', factsWaiting: 'a', factsMovedFor: 'b', workRightsMovedAt: '2026-11-01'});
  storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc-1');
  const folder = path.join(cacheFolder(storage, 'acc-1'), 'texts');
  fs.mkdirSync(folder, {recursive: true});
  fs.writeFileSync(path.join(folder, 'profile.md'), PROFILE);
  fs.writeFileSync(path.join(folder, 'answers.md'), ANSWERS);
  const read = () => ['profile.md', 'answers.md'].map(name => fs.readFileSync(path.join(folder, name), 'utf8'));
  const asked = [];
  const ai = {client: {messages: {create: async request => { asked.push(request); return {content: [{type: 'text', text: '{}'}]}; }}}};
  return {storage, read, ai, asked};
}

test('a moved account: the Jobs load sorts nothing and asks no AI, and a form still reads every line', async () => {
  const {storage, read, ai, asked} = moved();
  for (let load = 0; load < 3; load++) assert.deepEqual(await judgeNew(storage, {ai}), {judged: 0, queued: 0, unclear: 0});
  assert.equal(asked.length, 0);
  assert.deepEqual(read(), [PROFILE, ANSWERS]);
  const texts = await profileTexts(storage);
  for (const line of ['notice period?: 2 months', 'UK?: No, I need sponsorship']) assert.ok(texts.answers.includes(line), line);
  assert.ok(texts.profile.includes('Earliest start date: 1 March 2027'));
});

test('a moved account: opening Your details changes nothing, writes no US row and runs no due move', async () => {
  const {storage, read, ai} = moved();
  const handlers = {}, logged = [];
  registerDetailsFactsHandlers({ipcMain: {handle: (name, fn) => { handlers[name] = (...args) => fn(null, ...args); }}, storage, DEMO: false,
    connected: () => true, needsNotion: () => null, log: (...line) => logged.push(line), ai: () => ai, copy: async () => ({dir: 'copy'})});
  const got = await handlers.detailsFacts();
  assert.equal(got.error, '');
  assert.deepEqual(read(), [PROFILE, ANSWERS]);
  assert.ok(!got.sections.eligibility.some(line => line.label === 'United States' && line.value));
  assert.deepEqual(logged.filter(([, message]) => /moved|concluded|organized|answers checked/.test(message)), []);
  assert.equal(storage.settings().factsMovedFor, 'b');
});
