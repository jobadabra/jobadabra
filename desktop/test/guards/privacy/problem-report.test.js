// Guard: privacy — a problem report (lib/problem-report.js) carries only fixed words, whole numbers and a random id: never a sentence, an address, a path or an employer.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CHECKS, DAY_CAP, createProblemReporter} from '../../../lib/problem-report.js';
import {create} from '../../../lib/telemetry.js';

function app({files = {}, settings = {}} = {}) {
  const posts = [], clock = {at: Date.parse('2026-12-21T10:00:00Z')};
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = create(storage, {version: '1', now: () => clock.at, fetcher: async (_url, init) => { posts.push(...JSON.parse(init.body).events); return {ok: true}; }});
  return {posts, files, settings, clock, storage, telemetry, report: createProblemReporter({storage, record: telemetry.record, flush: telemetry.flush, enabled: telemetry.enabled, now: () => clock.at})};
}
const A69 = {signal: 'state', check: 'ready-open-question', code: 'answer-new', flow: 'background', step: 'ready', key: 's1'};

test('nothing a person wrote or read leaves, whichever field it is put in; a report made while another is being sent is not lost', async () => {
  const one = app(), leaks = ['Do you need a visa?', 'https://jobs.harbor.example/42', '/Users/sam/cv.pdf', 'harbor-mobility'];
  for (const leak of leaks) {
    one.report({...A69, key: leak, code: leak, flow: leak, step: leak, attempt: leak, store: leak, seconds: leak, n: leak, button: leak, trail: [[leak, 3], [leak, leak], leak], company: leak});
    assert.equal(one.report({...A69, check: leak}), false);
    assert.equal(one.report({...A69, signal: leak}), false);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(one.posts.length, leaks.length);
  const sent = JSON.stringify([one.posts, one.telemetry.shown()]);
  for (const leak of leaks) assert.ok(!sent.includes(leak), leak);
  assert.deepEqual([one.posts[0].kind, one.posts[0].code, one.posts[0].button, one.posts[0].trail], ['problem', 'other', 'other', [['other', 3]]]);
});

test('sent at once, once per application and cause, also after a restart, and shown in "See what\'s sent"', () => {
  const one = app();
  assert.deepEqual([one.report(A69), one.report(A69), app({files: one.files}).report(A69), one.report({...A69, key: 's2'})], [true, false, false, true]);
  assert.equal(one.posts[0].check, 'ready-open-question');
  assert.equal(one.telemetry.shown()[0].kind, 'problem');
});

test('at most 20 a day; nothing sent or written with reports off; a full disk never reaches the caller', () => {
  const one = app();
  for (let i = 0; i < DAY_CAP + 5; i++) one.report({...A69, key: `s${i}`});
  assert.equal(JSON.parse(one.files['problems-told.json']).n, DAY_CAP);
  one.clock.at += 86400_000;
  assert.equal(one.report({...A69, key: 'tomorrow'}), true);
  const off = app({settings: {telemetry: false}});
  assert.deepEqual([off.report(A69), off.posts, off.files], [false, [], {}]);
  const full = createProblemReporter({storage: {readText: () => '', writeText: () => { throw new Error('disk full'); }}, record: () => assert.fail('sent'), flush: () => {}, enabled: () => true});
  assert.equal(full(A69), false);
});

test('every code has the shape the site keeps', () => {
  for (const code of Object.values(CHECKS).flat()) assert.match(code, /^[a-z][a-z0-9_-]{0,39}$/);
});
