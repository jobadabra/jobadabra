// A tab whose AI cannot answer stops its fill, and a good answer lifts it (extension/ai-stopped.js); the fill stops before any guess (extension/fill-flow-read.js askPage).
// Owner, 16 Dec 2026: "Stop, say it and offer buttons on how to fix it".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {aiStoppedOn, noteAiAnswer} from '../../extension/ai-stopped.js';

test('the app\'s "cannot answer" is kept for the tab until the next answer that is not a stop, an unsure one or none included', () => {
  for (const next of [{ok: true, kind: 'form', role: 'form'}, {ok: true, kind: '', error: 'unsure (0.4)'}, null]) {
    noteAiAnswer(3, {ok: true, kind: '', error: 'Gemini: …', aiStopped: {reason: 'limit'}});
    assert.deepEqual(aiStoppedOn(3), {reason: 'limit'});
    noteAiAnswer(3, next);
    assert.equal(aiStoppedOn(3), null, `${JSON.stringify(next)}: the person may have fixed the AI, the next fill is not stopped for nothing`);
  }
  assert.equal(aiStoppedOn(4), null);
});

// The page's reads and every other browser call answer nothing; only the flow's own parts are watched.
function browser() {
  const anything = () => new Proxy(() => Promise.resolve(undefined), {get: (_target, key) => (key === 'then' ? undefined : anything())});
  globalThis.chrome = new Proxy({}, {get: () => anything()});
  globalThis.fetch = () => Promise.resolve({ok: true, json: async () => ({ok: true})});
}

test('a page asked of an AI that cannot answer ends the fill as "ai_stopped": no climb to the digest, no guess', async () => {
  browser();
  const {askPage} = await import('../../extension/fill-flow-read.js');
  const calls = [], ended = [];
  const tab = {id: 9, url: 'https://jobs.example/acme/1/application'};
  const askKind = async (_tab, options = {}) => { calls.push(options.digest ? 'digest' : 'kind'); noteAiAnswer(9, {ok: true, kind: '', aiStopped: {reason: 'limit'}}); return null; };
  const step = {tab, jobUrl: 'https://jobs.example/acme/1', live: tab, gen: 1, counts: {fields: 3, textareas: 0, passwords: 0},
    flow: {askKind, late: () => false, emptyShape: () => false, sayStep: () => {}, progress: async () => {}, writeState: async (_id, value) => { ended.push(value.state); },
      deadEndHere: async (_tab, _job, _host, why) => { ended.push(why); }}};
  assert.equal(await askPage(step), false);
  assert.deepEqual(calls, ['kind'], 'asked once: the digest and the picture are not asked of an AI that cannot answer');
  assert.deepEqual(ended, ['error', 'ai_stopped']);
});
