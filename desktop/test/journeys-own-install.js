// Journey: a lost computer, its weekly backup opened on a new one (31 Dec 2026): the backup holds none of the old computer's own keys, the new one gets its own AI key, and Focus says Always on has to be turned on again (lib/own-install.js).
// Why the key matters: the site gives a number its key once, so a new computer that went on under the old number without its key would have no Built-in AI. Loaded by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

test('scenario: the weekly backup of a lost computer opened on a new one: it is its own computer, with an AI key, and says what to turn on', async t => {
  const {createStorage} = await import('../lib/storage.js'), {ensureTrialKey} = await import('../lib/ai-free.js'), {ownInstall} = await import('../lib/own-install.js');
  const archive = await import('../lib/archive.js'), reset = await import('../lib/reset.js'), backup = await import('../lib/backup.js'), {leftToReconnect} = await import('../renderer/after-import-model.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-lost-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const sealed = who => ({encrypt: value => Buffer.from(`${who}:${value}`).toString('base64'),
    decrypt: value => { const text = Buffer.from(value, 'base64').toString(); if (!text.startsWith(`${who}:`)) throw new Error('sealed elsewhere'); return text.slice(who.length + 1); }});
  const given = new Set(), fetcher = async (_url, {body}) => {   // the site: one key per number
    const {install} = JSON.parse(body);
    if (given.has(install)) return new Response('{"error": "used"}', {status: 429});
    given.add(install);
    return new Response(JSON.stringify({token: `key-of-${install}`}));
  };
  const lost = createStorage(path.join(root, 'lost'), sealed('lost'));
  lost.saveSettings({setupDone: true, telemetryId: 'lost-number', hostedSearch: {on: true, email: 'someone@example.com', after: 9}});
  await ensureTrialKey(lost, fetcher);
  assert.equal(lost.secret('JOBADABRA_TRIAL_KEY'), 'JPF1.lost-number.key-of-lost-number');
  const {file} = await backup.run(lost, {target: path.join(root, 'backups'), log: () => {}});
  const opened = path.join(root, 'opened');
  fs.mkdirSync(opened);
  await archive.unpack(file, opened);
  for (const name of fs.readdirSync(opened, {recursive: true}).filter(name => fs.statSync(path.join(opened, name)).isFile())) assert.ok(!fs.readFileSync(path.join(opened, name), 'utf8').includes('key-of-lost-number'), `${name} holds a key of the lost computer`);

  const fresh = createStorage(path.join(root, 'fresh'), sealed('fresh'));
  fresh.saveSettings({telemetryId: 'fresh-number'});
  await reset.stageImport(fresh.dir, file, {own: ownInstall(fresh)});
  assert.equal(reset.applyPending(fresh.dir).imported, true);
  const next = createStorage(fresh.dir, sealed('fresh'));
  reset.adoptImported(next);
  await ensureTrialKey(next, fetcher);
  assert.equal(next.secret('JOBADABRA_TRIAL_KEY'), 'JPF1.fresh-number.key-of-fresh-number');
  assert.equal(next.settings().setupDone, true, 'the person\'s own data is back');
  assert.ok(leftToReconnect({settings: next.settings(), hasCv: true, aiWorks: true}).includes('always'));
});
