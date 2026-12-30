// An old backup imported, as the person meets it (lib/after-import.js): nothing is sent by itself until they turn it on again. Real files in temporary folders; loaded by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as reset from '../lib/reset.js';
import {createStorage} from '../lib/storage.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {applyPatch, autoConfirmed} from '../renderer/apply-settings-model.js';
import {cadence} from '../lib/cadence.js';
import {leftToReconnect} from '../renderer/after-import-model.js';

const url = 'https://jobs.example.test/role', plain = {encrypt: v => v, decrypt: v => v};
const final = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'page-1'};

// Why (owner, 30 Dec 2026): "Automatic applying comes back off, after a restore and after an imported backup". A queued job carries its own yes, so the switch alone would not stop it.
test('journey: a backup with Full automation on and a job queued under it: after the import the form waits for the person, and a new yes sends again', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-after-import-')), dir = path.join(root, 'app'), file = path.join(root, 'backup.tgz');
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  fs.mkdirSync(dir);
  const old = createStorage(dir, plain), before = new Date('2026-12-29T10:00:00Z'), imported = new Date('2026-12-30T10:00:00Z');
  old.saveSettings({setupDone: true, lastMailOkAt: before.toISOString(), schedule: {search: 4, apply: 2}, ...applyPatch({}, {mode: 'auto', autoConfirmedAt: before.toISOString()}, {chosen: true, now: before})});

  const app = {id: 'app-1', url, stage: 'Kit ready', company: 'Fictional Cloud'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === url ? app : null;
    if (entity === 'applications' && method === 'list') return [app];
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && method === 'update') return Object.assign(app, args.fields);
    if (entity === 'events' && method === 'list') return events;
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    if (entity === 'matches') return null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const now = {ms: before.getTime()}, storeOf = storage => createBackgroundApplyStore(storage, {call, now: () => now.ms, realNow: () => now.ms});
  await storeOf(old).queue(url, 's1', 'auto', {...old.settings().apply, auto: {waitMin: 0}});
  await reset.exportTo(dir, file);

  await reset.stageImport(dir, file, {now: imported});
  assert.equal(reset.applyPending(dir).imported, true);
  const back = createStorage(dir, plain);
  assert.deepEqual([autoConfirmed(back.settings()), back.settings().apply.mode, cadence(back.settings()).apply, cadence(back.settings()).search], [false, 'fill', 0, 4], 'both switches are off, the searches go on');
  assert.deepEqual(leftToReconnect({settings: back.settings(), hasCv: true, gmail: false}), ['ai', 'gmail', 'mode', 'times'], 'and Focus says so');

  now.ms = imported.getTime() + 60000;
  const store = storeOf(back), config = {auto: {waitMin: 0}};
  assert.equal((await store.interrupted(url, 's1', {quit: true})).mode, 'fill', 'the old queue goes on as a form to fill');
  await store.claim(url, 's1', 'browser');
  assert.equal((await store.ready(url, 's1', 'browser', final)).state, 'ready_for_review', 'the person sends it');
  assert.equal((await store.reserve(url, 's1', 'browser', final, config)).submit, false);

  sections.delete('Background Apply');   // another job, after the person turned it on again
  back.saveSettings(applyPatch(back.settings(), {mode: 'auto', autoConfirmedAt: new Date(now.ms).toISOString()}, {chosen: true, now: new Date(now.ms)}));
  await store.queue(url, 's2', 'auto', {...back.settings().apply, auto: {waitMin: 0}});
  await store.claim(url, 's2', 'browser');
  await store.ready(url, 's2', 'browser', final);
  assert.equal((await store.reserve(url, 's2', 'browser', final, config)).submit, true, 'a yes given since the import counts');
});
