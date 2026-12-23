// A256: a form the app holds on a question, then filled (by our own refused press or by the person) and judged ready, moves on to Ready to send. Nothing here presses Submit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createAfterEdit, formSaidReady} from '../../../lib/named-refusal.js';

const held = (more = {}) => ({background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', ...more}});
function rig(t, row, left = 0) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const did = [];
  const edited = createAfterEdit({item: () => row, left: async () => left, goOn: async () => did.push('on'), back: async () => did.push('back'), log: () => {}, wait: 4000});
  const rest = async () => { t.mock.timers.tick(4000); for (let i = 0; i < 5; i++) await Promise.resolve(); };
  return {did, edited, rest};
}

test('A256 a held form judged ready goes on, whoever filled the last field, once per page', async t => {
  const {did, rest} = rig(t, held());
  formSaidReady('a', 'page1'); await rest();
  assert.deepEqual(did, ['on']);
  formSaidReady('a', 'page1'); await rest();
  assert.deepEqual(did, ['on'], 'the same page is never judged on a loop');
  formSaidReady('a', 'page2'); await rest();
  assert.deepEqual(did, ['on', 'on']);
});

test('A256 a held form the person completes on its page goes on after their edits', async t => {
  const {did, edited, rest} = rig(t, held());
  edited('a'); await rest();
  assert.deepEqual(did, ['on']);
});

test('A256 a required field still empty keeps it with the person', async t => {
  const {did, rest} = rig(t, held(), 1);
  formSaidReady('a', 'page1'); await rest();
  assert.deepEqual(did, []);
});

test('A256 only a question hand-over of a run the person sends: never Full automation, a check, a stop or a pressed Send', async t => {
  for (const [i, row] of [held({mode: 'auto'}), held({reason: 'captcha_runtime'}), held({reason: 'stopped'}), held({unsurePress: true}), {...held(), outcome: 'submitted'}].entries()) {
    const {did, rest} = rig(t, row);
    formSaidReady('a', `p${i}`); await rest();
    assert.deepEqual(did, [], `row ${i}`);
    t.mock.timers.reset();
  }
});

test('A256 the controller hears a ready judgment of a job it holds, and still gives no proof for it', async t => {
  const app = {id: 'a1', url: 'https://jobs.example.test/1', stage: 'Kit ready'}, records = new Map(), sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]);
  const call = async (_storage, entity, method, args) => {
    if (method === 'get') return app;
    if (method === 'section') return sections.get(args.name) || '';
    if (method === 'set_section') return sections.set(args.name, args.markdown);
    return method === 'list' ? [] : {};
  };
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report() {}, startForm: item => { records.set(item.id, {...item, startedAt: new Date(1000).toISOString()}); return records.get(item.id); }};
  const controller = createBackgroundApplyController({}, {store: createBackgroundApplyStore({}, {call, now: () => 1000, uuid: () => 'attempt'}), now: () => 1000, started: 0, config: () => ({mode: 'fill', chosenAt: 'chosen'}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify() {}, log() {}});
  await controller.enqueue([app], 'fill');
  await controller.handle({action: 'poll', owner: 'o'});
  await controller.handle({action: 'manual', owner: 'o', session: 's1', reason: 'incomplete_or_uncertain'});
  const {did, rest} = rig(t, {get background() { return records.get('s1').background; }});
  const proof = await controller.judgment({background: {owner: 'o', session: 's1'}, sketch: {url: app.url, controls: [], buttons: [], texts: [], frames: []}}, {answer: 'ready', step: 'final', confidence: 1});
  assert.equal(proof, null);
  await rest();
  assert.deepEqual(did, ['on']);
});
