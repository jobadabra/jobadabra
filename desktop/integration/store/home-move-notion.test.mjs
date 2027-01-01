// Layer 3 (Node + the real engine + the Notion stand-in, no window): Notion → this computer (lib/home-move.js, src/stores/move.py), made-up data.
// Cut off while it copies, while it compares and with Notion gone, it leaves Notion the home; the next try ends it. A run asked for in the pause starts on the new home.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {startNotionFake} from '../../e2e/lib/notion-fake.mjs';

// The app's own isolation switches, set before the app's modules read them (lib/notion-core.js reads the base URL when it loads).
const standIn = await startNotionFake();
Object.assign(process.env, {JOBADABRA_E2E: '1', JOBADABRA_E2E_NOTION_BASE_URL: standIn.url, JOBADABRA_E2E_NOTION_STANDIN: '1', JOBADABRA_FOLLOW_APP: '0'});
const {createStorage} = await import('../../lib/storage.js');
const {moveToNotion} = await import('../../lib/store-move.js');
const {moveToThisComputer} = await import('../../lib/home-move.js');
const pause = await import('../../lib/moving-pause.js');
const pipelineRun = await import('../../lib/pipeline-run.js');
const {call} = await import('../../lib/store/engine.js');
const {ensureKnowledgePage} = await import('../../lib/store/notion.js');
const {WANTED, countsIn, publish, repair, knowledgeOnWith, installerWith} = await import('./storemove-support.mjs');

/** The real run, killed as a power cut would at the `nth` run's first job. */
const killed = nth => { let runs = 0; return (storage, args, onLine, extra, options) => {
  let child = null; const mine = ++runs;
  return pipelineRun.run(storage, args, onLine, extra, {...options, onChild: spawned => { child = spawned; }, onText: text => { options.onText(text); if (mine === nth && /moving applications 1\//.test(text)) child.kill('SIGKILL'); }});
}; };

test('Notion to this computer: cut off three ways it changes nothing, then everything arrives and Notion is as it was', async () => {
  const {profile, storage} = await installerWith(createStorage)(standIn);
  assert.equal((await moveToNotion(storage, {repair, publish, knowledgePage: knowledgeOnWith(ensureKnowledgePage)(standIn)})).ok, true, 'the made-up data is in Notion');
  const before = await call(storage, 'applications', 'list'), held = countsIn(standIn), text = name => call(storage, 'texts', 'get', {name}), profileThere = await text('profile');
  assert.ok(profileThere.trim());
  assert.equal(before.length, WANTED.applications);

  const gone = process.env.JOBADABRA_E2E_NOTION_BASE_URL;
  process.env.JOBADABRA_E2E_NOTION_BASE_URL = 'http://127.0.0.1:9';   // nothing listens there: no internet
  const offline = await moveToThisComputer(storage);
  process.env.JOBADABRA_E2E_NOTION_BASE_URL = gone;
  for (const [how, answer] of [['no internet', offline], ['killed while it copied', await moveToThisComputer(storage, {run: killed(1)})], ['killed while it compared', await moveToThisComputer(storage, {run: killed(2)})]]) {
    assert.deepEqual(answer, {ok: false, reason: 'stopped'}, how);
    assert.deepEqual([storage.settings().store, pause.moving(), fs.existsSync(path.join(profile, 'data', 'tracker.sqlite'))], ['notion', false, false], how);
  }

  let asked = null;
  const done = await moveToThisComputer(storage, {onStage: stage => { if (stage === 'checking') asked = call(storage, 'applications', 'list'); }});
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.equal(storage.settings().store, 'sqlite');
  assert.deepEqual((await asked).map(a => a.id).sort(), before.map(a => a.id).sort(), 'the run asked for in the pause read the new home');
  assert.ok(fs.existsSync(path.join(profile, 'data', 'tracker.sqlite')) && fs.readdirSync(path.join(profile, 'data', 'files')).length);
  assert.equal(fs.readFileSync(path.join(profile, 'profile.md'), 'utf8'), profileThere);
  assert.deepEqual(await call(storage, 'applications', 'list'), before, 'each job as it was, its dates and id too');
  assert.equal((await call(storage, 'events', 'list')).length, WANTED.events);
  assert.equal((await call(storage, 'interviews', 'list')).length, WANTED.interviews);
  assert.deepEqual(countsIn(standIn), held, 'Notion holds what it held');
});

test('teardown', async () => { await standIn.close(); });
