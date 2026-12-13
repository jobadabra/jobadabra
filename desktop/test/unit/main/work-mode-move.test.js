// The older Work mode goal becomes the Locations card's first answer once, only when the card has none (owner, 14 Dec 2026); text it cannot read whole is never guessed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {moveWorkMode, wordsOfWorkMode} from '../../../lib/work-mode-move.js';

test('the modes the old picker wrote are read; both, or anything more than the modes, is left alone', () => {
  for (const [said, words] of [['Remote', ['Remote only', 'Anywhere']], ['Remote only', ['Remote only', 'Anywhere']], ['Fully remote', ['Remote only', 'Anywhere']], ['On-site, Hybrid', ['No']], ['On-site only', ['No']], ['Hybrid', ['No']],
    ['On-site, Hybrid, Remote', null], ['Hybrid or remote', null], ['No remote', null], ['Hybrid, at most 2 days in Zurich', null], ['❓ on-site / hybrid / remote acceptable?', null], ['Télétravail', null], ['', null]]) {
    assert.deepEqual(wordsOfWorkMode(said), words, said);
  }
});

function setup(search, synced = search) {
  const files = {'config/search.json': JSON.stringify(search)}, edits = [], runs = [];
  return {edits, runs, storage: {readText: name => files[name]}, editLists: async (_storage, asked) => { edits.push(asked); },
    deps: {run: async (_storage, args) => { runs.push(args.join(' ')); files['config/search.json'] = JSON.stringify(synced); }}};
}

test('no answer on the card: the saved Work mode becomes it', async () => {
  const s = setup({});
  assert.deepEqual(await moveWorkMode(s.storage, 'Remote', s), {mode: 'remote', from: []});
  assert.deepEqual(s.edits, [{remote: {set: ['Remote only', 'Anywhere']}}]);
});

test('an answer on the card always wins, also one given on another computer; unreadable settings are never written', async () => {
  for (const s of [setup({remote_jobs: ['Yes']}), setup({remote_jobs: ['Europe']}), setup({}, {remote_jobs: ['Portugal']})]) {
    assert.equal(await moveWorkMode(s.storage, 'On-site', s), null);
    assert.deepEqual(s.edits, []);
  }
  const broken = setup({});
  broken.storage.readText = () => '{"remote_jobs": [';
  assert.equal(await moveWorkMode(broken.storage, 'On-site', broken), null);
  assert.deepEqual([...broken.edits, ...broken.runs], []);
});
