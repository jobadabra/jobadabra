// A store read that got no answer is asked once more (lib/store/engine.js), and only the last try counts. Never a write.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {call} from '../../../lib/store/engine.js';

const SILENT = {code: 1, stdout: JSON.stringify({error: 'NoAnswer: Notion did not answer'})}, FINE = {code: 0, stdout: JSON.stringify({result: {id: 'a'}})};
function rig(answers) {
  const asked = [], waits = [];
  const run = async (storage, args, onLine, env, options) => { asked.push(options.asksAgain); return answers[asked.length - 1]; };
  return {asked, waits, ask: method => call({}, 'matches', method, {url: 'https://jobs.example.com/1'}, {run, wait: async ms => waits.push(ms)})};
}

test('the first read is silent and the second works: the caller gets the answer, and the first try is not reported', async () => {
  const {asked, waits, ask} = rig([SILENT, FINE]);
  assert.deepEqual(await ask('get'), {id: 'a'});
  assert.deepEqual(asked, [['NoAnswer'], []]);
  assert.deepEqual(waits, [3000]);
});

test('both are silent: the caller is told, after two tries, and the last one is the one reported', async () => {
  const {asked, ask} = rig([SILENT, SILENT, FINE]);
  await assert.rejects(ask('get'), /NoAnswer: Notion did not answer/);
  assert.deepEqual(asked, [['NoAnswer'], []]);
});

test('a write that got no answer is never sent again', async () => {
  for (const method of ['update', 'set_section', 'add']) {
    const {asked, ask} = rig([SILENT, FINE]);
    await assert.rejects(ask(method), /NoAnswer/);
    assert.deepEqual(asked, [[]]);
  }
});
