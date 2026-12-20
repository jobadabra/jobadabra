// Full automation's optional wait before it sends starts over only when the form itself changed, never because the page was scrolled (owner, 20 Dec 2026: "Yes, fix it (Recommended)").
// Why: the app's own check scrolls Submit into view after the first verdict, so the second one saw every field at another place and the whole wait ran twice (3 of 11 journey runs: 328 s, not 28 s).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const MINUTE = 60000, SETTINGS = {mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 5}};
const field = (at, extra = {}) => ({type: 'text', label: 'First name *', match: 'yes', required: true, at, state: 'filled', ...extra});
const sketch = (...controls) => ({url: 'https://jobs.example.test/1', controls, buttons: ['Send'], texts: [], frames: [], onTop: null});

// The real store and controller over a store in memory; `ready(sketch)` is one verdict on the form as the extension reports it.
async function waiting() {
  let time = 1000, ids = 0;
  const app = {id: 'a1', url: 'https://jobs.example.test/1', stage: 'Kit ready'}, records = new Map(), sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]);
  const call = async (_storage, entity, method, args) => {
    if (method === 'get') return app;
    if (method === 'section') return sections.get(args.name) || '';
    if (method === 'set_section') return sections.set(args.name, args.markdown);
    return method === 'list' ? [] : {};
  };
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report() {}, startForm: item => { records.set(item.id, {...item, startedAt: new Date(time).toISOString()}); return records.get(item.id); }};
  const controller = createBackgroundApplyController({}, {store: createBackgroundApplyStore({}, {call, now: () => time, uuid: () => 'attempt'}), now: () => time, started: 0, config: () => SETTINGS, uuid: () => (ids++ ? `proof${ids}` : 's1'), terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify() {}, log() {}});
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'o'});
  const ready = async page => controller.handle({action: 'ready', owner: 'o', session: 's1', requiredComplete: true, pageCurrent: true, safe: true, factsOnly: true,
    ...(await controller.judgment({background: {owner: 'o', session: 's1'}, sketch: page}, {answer: 'ready', step: 'final', submitControl: 'Send', confidence: 1, botCheck: false}))});
  return {ready, pass: ms => { time += ms; }};
}

test('the same form, scrolled by our own check, is sent when its wait is over', async () => {
  const {ready, pass} = await waiting();
  assert.equal((await ready(sketch(field('50,23')))).reason, 'waiting');
  pass(5 * MINUTE);
  assert.equal((await ready(sketch(field('50,0')))).submit, true, 'only the place on screen changed');
});

test('a form that really changed waits its whole time again, so the person can look at it', async () => {
  for (const changed of [sketch(field('50,23', {state: 'empty'})), sketch(field('50,23', {label: 'Salary *'})), sketch(field('50,23'), field('50,40', {label: 'Visa *'})), {...sketch(field('50,23')), texts: ['The form was updated']}]) {
    const {ready, pass} = await waiting();
    await ready(sketch(field('50,23')));
    pass(5 * MINUTE);
    const again = await ready(changed);
    assert.deepEqual([again.submit, again.reason], [false, 'waiting']);
    pass(5 * MINUTE);
    assert.equal((await ready(changed)).submit, true);
  }
});
