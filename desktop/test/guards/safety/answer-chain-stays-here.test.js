// Guard: privacy — how each answer came about holds the person's answers: it stays on this computer, out of Notion, the store's run record, every backup and export, feedback and logs, and goes with its job.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {runRecord, runBlocks, notionExtras} from '../../../../app-core/src/extension-run-record.js';
import {answerChainRoute, answerChainsFor} from '../../../lib/answer-chain.js';
import {buildLogs} from '../../../lib/feedback-bundle.js';
import {exported} from '../../../lib/reset.js';

const here = path.resolve(import.meta.dirname, '../../../..'), read = file => fs.readFileSync(path.join(here, file), 'utf8');
const JOB = 'https://jobs.example.com/acme/1', SECRET = 'MARK-day-rate-700';
const field = {question: 'Day rate', looked: [{place: 'kit', result: 'found', value: SECRET}], won: {place: 'kit', value: SECRET}, outcome: 'filled', wrote: SECRET, kept: SECRET};
function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-guard-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(path.join(dir, 'settings.json'), '{}');
  const storage = {dir, path: name => path.join(dir, name), settings: () => ({})};
  return {dir, storage, send: answerChainRoute(storage)};
}

test('the route keeps it and answers nothing of it', t => {
  const {storage, send} = rig(t);
  assert.deepEqual(send({url: JOB, pageUrl: JOB, fields: [field]}), {ok: true});
  assert.ok(JSON.stringify(answerChainsFor(storage).read(JOB)).includes(SECRET));
  const demo = rig(t); answerChainRoute(demo.storage, {demo: true})({url: JOB, fields: [field]});
  assert.equal(answerChainsFor(demo.storage).read(JOB), null);
});

test('no backup or export takes it, and "send logs" does not hold it', t => {
  const {dir, send} = rig(t);
  send({url: JOB, pageUrl: JOB, fields: [field]});
  assert.ok(fs.existsSync(path.join(dir, 'answer-chains')));
  assert.deepEqual(exported(dir), ['settings.json']);
  assert.ok(!buildLogs({folder: dir}).text.includes(SECRET));
});

test('the run record, which may be a Notion row, never holds a chain, even one put into the run by mistake', () => {
  const run = {url: JOB, started: '2026-12-23T10:00:00Z', ended: '2026-12-23T10:01:00Z', trace: [{label: 'Day rate', outcome: 'filled', source: 'kit'}], chain: [field], fields: 1};
  const record = runRecord(run);
  for (const made of [record, runBlocks(run), notionExtras(record.fields)]) assert.ok(!JSON.stringify(made).includes(SECRET));
});

test('the extension sends it to the app only, and neither side writes it to a log', () => {
  for (const file of ['extension/fill-tab-finish.js', 'extension/held-at-send.js']) {
    const code = read(file), at = code.indexOf("'/extension/answer-chain'");
    assert.ok(at > 0 && code.indexOf("'/extension/answer-chain'", at + 1) < 0, file);
    assert.match(code.slice(at - 120, at), /usesApp\(config\)/, `${file}: never to a Worker`);
  }
  for (const file of ['desktop/lib/answer-chain.js', 'desktop/scripts/answer-chain.mjs', 'extension/answer-chain.js', 'extension/page/answer-chain.js']) assert.doesNotMatch(read(file), /appLog|console\.|decide\(|from '\.\/log\.js'|captureException|track\(/, file);
});

test('it goes when its job is deleted, dismissed, cancelled or cleared from the list', () => {
  const pipeline = read('desktop/lib/pipeline-commands.js'), sessions = read('desktop/lib/session-handlers.js');
  assert.match(pipeline, /'delete', url\][\s\S]{0,300}answerChainsFor\(storage\)\.forget\(url\)/);
  assert.match(pipeline, /status === 'dismissed'\) answerChainsFor\(storage\)\.forget\(url\)/);
  assert.match(pipeline, /!dryRun\) answerChainsFor\(storage\)\.forgetAll\(\)/);
  assert.match(sessions, /async function endCancelled[\s\S]*answerChainsFor\(storage\)\.forget\(old\.url\)[\s\S]*cancelled by the user/);
});
