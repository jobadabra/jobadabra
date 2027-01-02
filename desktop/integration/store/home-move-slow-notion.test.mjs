// Layer 3 (Node + the real engine + the Notion stand-in, no window): a move that reads for longer than the watchdog's limits is not stopped (2 Jan 2027: the owner's
// first real move was stopped after 15 minutes without a printed line, while it was reading). The limits are made small and every Notion answer slow; made-up data.
import assert from 'node:assert/strict';
import http from 'node:http';
import {test} from 'node:test';
import {startNotionFake} from '../../e2e/lib/notion-fake.mjs';

const SLOW_MS = 300, IDLE_MS = 3000, TOTAL_MS = 4000;
const standIn = await startNotionFake();
let wait = 0, asked = 0;
const slow = http.createServer((request, response) => {
  asked += 1;
  setTimeout(() => {
    const on = http.request(standIn.url + request.url, {method: request.method, headers: request.headers}, answer => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); });
    on.on('error', () => response.destroy());
    request.pipe(on);
  }, wait);
});
await new Promise(done => slow.listen(0, '127.0.0.1', done));
Object.assign(process.env, {JOBADABRA_E2E: '1', JOBADABRA_E2E_NOTION_BASE_URL: standIn.url, JOBADABRA_E2E_NOTION_STANDIN: '1', JOBADABRA_FOLLOW_APP: '0', JOBADABRA_SIGN_OF_LIFE_S: '0.5'});
const {createStorage} = await import('../../lib/storage.js');
const {moveToNotion} = await import('../../lib/store-move.js');
const {moveToThisComputer} = await import('../../lib/home-move.js');
const pipelineRun = await import('../../lib/pipeline-run.js');
const {ensureKnowledgePage} = await import('../../lib/store/notion.js');
const {publish, repair, knowledgeOnWith, installerWith} = await import('./storemove-support.mjs');

test('a slow Notion: the reading takes far longer than both limits, and the move still arrives', async () => {
  const {storage} = await installerWith(createStorage)(standIn);
  assert.equal((await moveToNotion(storage, {repair, publish, knowledgePage: knowledgeOnWith(ensureKnowledgePage)(standIn)})).ok, true, 'the made-up data is in Notion');
  process.env.JOBADABRA_E2E_NOTION_BASE_URL = `http://127.0.0.1:${slow.address().port}`;
  wait = SLOW_MS;
  Object.assign(pipelineRun.LIMITS, {idleMs: IDLE_MS, totalMs: TOTAL_MS, checkMs: 100, killAfterMs: 500});
  const began = Date.now(), done = await moveToThisComputer(storage);
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.ok(Date.now() - began > TOTAL_MS && asked > 40, `${asked} requests`);
});

test('teardown', async () => { slow.close(); await standIn.close(); });
