// lib/covered-upkeep.js: a computer whose searches our servers run still looks over its applications. Made-up account and jobs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyingNow, coveredUpkeep, EVERY_MS} from '../../../lib/covered-upkeep.js';

const world = (mail = {ok: true, applied: 0, left: 0}) => {
  let settings = {};
  const ran = [], story = [];
  return {ran, story, deps: {now: () => EVERY_MS * 10, log: () => {}, pull: async () => { story.push('mail'); return mail; },
    runEngine: async (args, env) => { story.push('upkeep'); ran.push({args, env}); return {code: 0}; }},
    storage: {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}};
};

test('nothing runs until the window has said what is being applied to', async () => {
  const w = world();
  assert.equal(await coveredUpkeep(w.storage, w.deps), false);
  assert.deepEqual(w.story, []);
});

test('mail first, then once a day, sparing the jobs in Applying', async () => {
  const w = world();
  applyingNow([{url: 'https://jobs.example/1'}, {url: ''}]);
  assert.equal(await coveredUpkeep(w.storage, w.deps), true);
  assert.equal(await coveredUpkeep(w.storage, w.deps), false);
  assert.deepEqual(w.story, ['mail', 'upkeep']);
  assert.deepEqual(w.ran[0], {args: ['src.notion.ledger', 'upkeep'], env: {JOBADABRA_BUSY: '["https://jobs.example/1"]'}});
});

test('mail still waiting, or not read: nothing is called silent', async () => {
  for (const mail of [{ok: true, applied: 1, left: 1}, {ok: false}]) {
    const w = world(mail);
    applyingNow([]);
    await coveredUpkeep(w.storage, w.deps);
    assert.deepEqual(w.ran[0].args, ['src.notion.ledger', 'upkeep', '--no-silence']);
  }
});

test('once our servers mark the silence themselves, this Mac leaves that rule to them and still closes taken-down postings', async () => {
  const w = world();
  applyingNow([]);
  await coveredUpkeep(w.storage, {...w.deps, theirs: () => true});
  assert.deepEqual(w.ran[0].args, ['src.notion.ledger', 'upkeep', '--no-silence']);
});
