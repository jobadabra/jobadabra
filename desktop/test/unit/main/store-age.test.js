// The person's own change goes with its age, and wins over an older value the copy kept (lib/store-age.js, lib/store-push.js), against a fake site that answers the agreed shape.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {byKey} from '../../../lib/store-age.js';
import {WORDS_VERSION} from '../../../lib/store-consent.js';
import {OPS_MAX, pushStore, STATE_FILE} from '../../../lib/store-push.js';

const URL = 'https://jobs.example.test/a', HOUR = 3_600_000, NOW = Date.parse('2026-12-31T12:00:00Z');
const computer = () => {
  const files = {}, settings = {storeConsent: {yes: {version: WORDS_VERSION, at: '2026-12-31T10:00:00Z'}}};
  return {files, settings: () => settings, saveSettings: change => Object.assign(settings, change), readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
};
// The copy holds "Saved" of age `theirs` and keeps it, unless an op says that is the value it replaces.
function site(theirs) {
  const ops = [];
  const post = async batch => {
    ops.push(...batch);
    return {ok: true, results: batch.map(op => (op.was?.stage === 'Saved' ? {opId: op.opId, status: 'ok', rev: 8, id: op.id}
      : {opId: op.opId, status: 'ok', rev: 7, id: op.id, kept: ['stage'], theirs: {stage: {value: 'Saved', ...theirs}}}))};
  };
  return {ops, post};
}
const push = async (theirs, changed) => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const s = site(theirs), mac = computer();
    const tables = {applications: [{id: 'r', url: URL, url_key: URL, stage: 'Dismissed'}], matches: []};
    const got = await pushStore(mac, {tables, changed, post: s.post, ask: async () => ({open: true}), now: () => NOW});
    return {got, ops: s.ops, record: JSON.parse(mac.files[STATE_FILE]).sent['applications/r']};
  } finally { delete process.env.JOBADABRA_SERVER_STORE; }
};
const mine = {[URL]: {stage: {value: 'Dismissed', at: NOW - HOUR}}};

test("the person's newer change goes with its age and is sent once more, and the copy takes it", async () => {
  for (const theirs of [{age: 7200}, {age: null}]) {
    const {got, ops, record} = await push(theirs, mine);
    assert.deepEqual(ops.map(op => [op.age, op.base, op.was]), [[{stage: 3600}, 0, undefined], [{stage: 3600}, 7, {stage: 'Saved'}]]);
    assert.deepEqual([got.sent, got.differs, record.kept], [1, undefined, undefined]);
  }
});

test('theirs newer, as old, or locked by a Send: not pushed again, and said to differ', async () => {
  for (const theirs of [{age: 60}, {age: 3600}, {age: 7200, locked: true}]) {
    const {got, ops} = await push(theirs, mine);
    assert.deepEqual([ops.length, got.sent, got.differs], [1, 0, 1]);
  }
});

test("a change the person did not make carries no age: unknown, or a program's value since theirs", async () => {
  for (const changed of [undefined, {}, {[URL]: {stage: {value: 'Saved', at: NOW - HOUR}}}]) {
    const {ops} = await push({age: 7200}, changed);
    assert.deepEqual(ops.map(op => op.age), [undefined]);
  }
});

test('the second try is on disk at once: a later batch that fails does not lose it', async () => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const s = site({age: 7200}), mac = computer(), row = (id, url) => ({id, url, url_key: url, stage: 'Dismissed'});
    const applications = [row('r', URL), ...Array.from({length: OPS_MAX}, (_, i) => row(`f${i}`, `${URL}/${i}`))];
    let requests = 0;
    const lost = async batch => { if (++requests > 1) throw new Error('offline'); return s.post(batch); };
    const options = {tables: {applications, matches: []}, changed: mine, ask: async () => ({open: true}), now: () => NOW};
    assert.equal((await pushStore(mac, {...options, post: lost})).reason, 'offline');
    await pushStore(mac, {...options, post: s.post});
    assert.deepEqual(s.ops.filter(op => op.urlKey === URL).map(op => op.was), [undefined, {stage: 'Saved'}]);
  } finally { delete process.env.JOBADABRA_SERVER_STORE; }
});

test("two spellings of one job: each field's later change, under its link key", () => {
  assert.deepEqual(byKey({a: {stage: {value: 'x', at: 2}}, b: {stage: {value: 'y', at: 1}, status: {value: 'z', at: 1}}, c: {}}, {a: 'k', b: 'k'}), {k: {stage: {value: 'x', at: 2}, status: {value: 'z', at: 1}}});
});
