// Guard: safety — a form in Ready to send that asks something new goes back to the person (lib/held-answer.js handBack), never one whose Send may have been pressed. The real store over a fake one; no browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {handBack} from '../../../lib/held-answer.js';

const URL = 'https://jobs.example.test/1', NOW = Date.parse('2026-12-22T12:00:00Z');
const config = {mode: 'auto', chosenAt: '2026-10-27T10:00:00Z', autoConfirmedAt: '2026-10-27T10:00:01Z', answers: 'facts', auto: {waitMin: 0}};
const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'page-1'};
// One application whose form is filled and waits for Send, in `mode`.
async function filled(mode) {
  const sections = new Map([['kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], app = {id: 'job-1', url: URL, fit: 90, company: 'Fictional Cloud', stage: 'Kit ready'};
  const key = name => (name.includes('kit') ? 'kit' : name);
  const call = async (_, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'list') return [app];
    if (method === 'section') return sections.get(key(args.name)) || '';
    if (method === 'set_section') { sections.set(key(args.name), args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${events.length + 1}`}; events.push(row); return row; }
    return null;
  };
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${events.length + 1}`});
  const {session} = await store.queue(URL, 's1', mode, {...config, mode});
  await store.claim(URL, session, 'browser');
  await store.ready(URL, session, 'browser', proof);
  return {store, item: {id: session, url: URL}, back: () => handBack({id: session, url: URL}, {store, owner: () => 'browser', cache: () => {}, serial: work => work()})};
}

test('a form that waits for Send goes back to the person on what is open', async () => {
  const {store, back} = await filled('fill');
  assert.equal((await store.read(URL)).state, 'ready_for_review');
  assert.equal(await back(), true);
  const {state, reason} = await store.read(URL);
  assert.deepEqual([state, reason], ['needs_user_handoff', 'incomplete_or_uncertain']);
});

test('a form whose Send may have been pressed stays exactly as it was', async () => {
  const {store, item, back} = await filled('auto');
  assert.equal((await store.reserve(URL, item.id, 'browser', proof, config)).submit, true);
  const before = await store.read(URL);
  assert.equal(await back(), false);
  assert.deepEqual(await store.read(URL), before);
});
