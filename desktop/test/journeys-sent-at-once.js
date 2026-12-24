// The person's Send on a slow store, as the owner met it (63 s to "Sent", 24 Dec 2026): Sent at once, the reservation after, repaired at the next start; imported by unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';

test('scenario: a slow store; the person presses Send, the site confirms at once, the app quits before the reservation lands; the next start adds it once and the job stays Sent (send-at-once)', async () => {
  const URL = 'https://jobs.example.test/journey-send', S = 's1', NOW = Date.parse('2026-12-24T05:16:00Z'), sections = new Map(), events = [];
  let down = true;
  const call = async (_s, entity, method, args) => {
    if (method === 'get') return {id: 'j1', url: URL, stage: 'Kit ready'};
    if (method === 'section') return sections.get(args.name) || '';
    if (method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (method === 'add') { if (down) throw new Error('store busy'); if (!events.some(e => e.source_id === args.source_id)) events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'a1', wait: async () => {}, log: () => {}});
  await store.queue(URL, S, 'fill', {mode: 'fill', chosenAt: 'x'}); await store.claim(URL, S, 'o');
  await store.ready(URL, S, 'o', {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'});
  assert.deepEqual(await store.personPress(URL, S, async () => ({ok: true})), {ok: true});
  assert.equal((await store.humanReceipt(URL, S, 'o', NOW)).state, 'receipt_confirmed', 'Sent at once, the reservation not written');
  for (let i = 0; i < 6; i++) await new Promise(done => setImmediate(done));
  assert.equal(events.length, 0, 'every try failed; the app quits');
  down = false;   // the next start
  const state = await store.read(URL);
  await store.reserveSent([{id: S, url: URL, background: state}]);
  await store.reserveSent([{id: S, url: URL, background: state}]);
  assert.deepEqual(events.map(e => e.source_id), [`background:${S}:a1`], 'added once, with the key of the write it stands for');
  assert.equal((await store.read(URL)).state, 'receipt_confirmed');
});
