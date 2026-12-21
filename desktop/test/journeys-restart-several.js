// The owner's restart of 21 Dec 2026, on the real store and controller: seven unfinished forms, the person continues the fifth. It took 4 min 36 s, because no form opened before all seven were read, saved and claimed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {KIT_SECTION} from '../lib/store/kit-section.js';

const url = n => `https://jobs.example.test/role/${n}`, before = Date.parse('2026-12-21T08:00:00Z'), restart = before + 3600000, owner = 'restarted-browser';
const proof = {answer: 'ready', step: 'final', submitControl: 'Submit', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, confidence: 1, signature: 'page'};

test('after a restart with seven unfinished forms the one the person continues opens beside two others, and each that ends lets the next one in', async () => {
  let time = before;
  const sections = new Map(), calls = [];
  const call = async (_storage, entity, method, args) => {
    calls.push(method);
    if (entity === 'applications' && method === 'get') return {id: args.url, url: args.url, stage: 'Kit ready'};
    if (entity === 'applications' && method === 'section') return args.name === KIT_SECTION ? '```json\n{"eligible":true,"answers":[]}\n```' : sections.get(args.app_id) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.app_id, args.markdown); return null; }
    if (entity === 'events') return method === 'list' ? [] : null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const makeStore = () => createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => 'fixture-attempt'});
  const numbers = [1, 2, 3, 4, 5, 6, 7], old = makeStore(), records = [];
  for (const n of numbers) {
    await old.queue(url(n), `s${n}`, 'fill', {mode: 'fill', chosenAt: 'c1'});
    await old.claim(url(n), `s${n}`, 'old-browser');
    records.push({id: `s${n}`, url: url(n), startedAt: new Date(before).toISOString(), background: {...await old.read(url(n))}});
  }
  time = restart;
  const store = makeStore();
  const controller = createBackgroundApplyController({}, {store, started: restart, now: () => time, stop: () => false, log: () => {}, notify: () => {}, config: () => ({mode: 'fill', chosenAt: 'c1'}), token: () => 'fictional', uuid: () => 'fresh', waiting: {add: () => {}},
    terminals: {list: () => records, record: id => records.find(each => each.id === id) || null, report: () => {}, byUrl: () => null}, browser: {start: async () => ({owner}), wake: async () => true, pageSocket: async () => ''}, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  const opened = new Set(), poll = async () => (await controller.handle({action: 'poll', owner})).jobs.map(job => job.session).filter(id => !opened.has(id) && opened.add(id));   // the forms this answer opens (one still opening is told again)

  await controller.page('s5');   // the person opens the fifth
  calls.length = 0;
  assert.deepEqual((await poll()).sort(), ['s1', 's2', 's5'], 'theirs is in the first answer to the browser');
  assert.deepEqual(await poll(), [], 'the others wait their turn');
  const filling = calls.length;
  await store.ready(url(5), 's5', owner, proof);
  assert.equal(calls.length - filling, 1, 'a finished fill is one write, no reads');
  await controller.handle({action: 'manual', session: 's1', owner, reason: 'incomplete_or_uncertain'});
  assert.deepEqual(await poll(), ['s3'], 'the first one that ended made room');
  assert.deepEqual(records.filter(record => record.background.waitsForSlot).map(record => record.id), ['s4', 's6', 's7']);
  await controller.handle({action: 'manual', session: 's2', owner, reason: 'captcha_runtime'});
  assert.deepEqual(await poll(), ['s4']);
});
