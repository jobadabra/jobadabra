// Guard: safety — a batch queued and claimed side by side (A57) loosens nothing: one run per job, at most 10 forms, its own mode and stamp on each, and Stop or Cancel all while it queues starts nothing afterwards.
// Why (21 Dec 2026, seen live): 5 jobs, one after another through the store, opened their first form 97 s after the press. The real store and controller; engine, list of sessions and browser are stand-ins.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {sameJob} from '../../../renderer/same-job.js';

const NOW = Date.parse('2026-12-21T10:00:00Z'), turn = () => new Promise(resolve => setImmediate(resolve));
const url = i => `https://jobs.example.test/${i}`, jobs = (n, from = 0) => Array.from({length: n}, (_, i) => ({url: url(i + from), title: `Role ${i + from}`, company: 'Example Co'}));

/** `hook(entity.method, args)`: runs before each store call answers; throwing fails that call. */
function world({hook = async () => {}, mode = 'fill', held = {}, log = () => {}} = {}) {
  const sections = new Map(Object.entries(held).map(([i, state]) => [url(i), JSON.stringify(state)])), records = new Map(), calls = [], closed = [], launches = [];
  let most = 0, now = 0, made = 0, woken = 0, clock = NOW;
  const call = async (_storage, entity, method, args) => {
    calls.push(`${method}`); most = Math.max(most, ++now);
    try {
      await turn(); await hook(`${entity}.${method}`, args);
      if (method === 'get') return {id: args.url, url: args.url, stage: 'Kit ready'};
      if (method === 'section') return sections.get(args.app_id) || '';
      if (method === 'set_section') { sections.set(args.app_id, args.markdown); return null; }
      return entity === 'events' && method === 'list' ? [] : null;
    } finally { now--; }
  };
  const list = () => [...records.values()];
  const terminals = {list, byUrl: address => list().filter(item => sameJob(item.url, address)).pop() || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id),
    startForm: given => { const open = list().find(item => sameJob(item.url, given.url) && !item.outcome); if (open) return open; const item = {...given, kind: 'form', outcome: '', startedAt: new Date(NOW).toISOString()}; records.set(given.id, item); return item; }};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW});
  const keeper = {settle: () => {}, has: () => false, snap: async () => {}, outlives: () => false, launch: async (job, claimed, from) => { launches.push([job.session, from]); return {...job, from}; }};
  const controller = createBackgroundApplyController({}, {started: NOW, store, terminals, keeper, notify: () => {}, log, stop: () => false, now: () => ++clock, uuid: () => `run-${String(++made).padStart(4, '0')}`, token: () => 'fictional', port: 1,
    config: () => ({mode, chosenAt: 'c1', autoConfirmedAt: 'a1'}), waiting: {add: () => {}},
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: () => { woken++; }, closeSession: async id => { closed.push(id); return true; }, sessionsWithPage: async () => new Set()}});
  return {controller, terminals, records, calls, launches, store, most: () => most, woken: () => woken, states: () => [...sections].map(([key, text]) => [key, JSON.parse(text)]), state: i => JSON.parse(sections.get(url(i)) || 'null'),
    poll: () => controller.handle({action: 'poll', owner: 'o1'})};
}

test('five jobs are queued and claimed side by side, three store calls at a time, in the list\'s order', async () => {
  const w = world(), result = await w.controller.enqueue(jobs(5), 'fill');
  assert.deepEqual(result.outcomes.map(each => [each.url, each.status]), jobs(5).map(job => [job.url, 'started']));
  assert.deepEqual([w.most(), w.calls.length, w.woken()], [3, 15, 1]);
  const polled = await w.poll();
  assert.deepEqual(polled.jobs.map(job => job.session), result.sessions, 'every form is handed out in one answer');
  assert.equal(new Set(w.states().map(([, state]) => state.launchedAt)).size, 1, 'one answer, one launch time');
  assert.deepEqual([w.most(), w.launches.map(([, from]) => from)], [3, Array(5).fill('queued')], 'each launch knows the state its claim came from');
});

test('one job that cannot be queued says why on its own outcome; the others start', async () => {
  const w = world({hook: async (what, args) => { if (what === 'applications.set_section' && args.app_id === url(1)) throw new Error('Notion did not save it'); }});
  const result = await w.controller.enqueue(jobs(4), 'fill');
  assert.deepEqual(result.outcomes.map(each => each.status), ['started', 'failed', 'started', 'started']);
  assert.deepEqual([result.ok, result.outcomes[1].reason, result.outcomes[1].fault, w.records.size, w.woken()], [true, 'Notion did not save it', 'not-saved', 3, 1]);
});

test('a claim the store refuses is logged once, with its form and the reason, and again after the reason changes', async () => {
  const lines = [], w = world({log: (_area, text, detail) => { if (/not handed to the browser/.test(text)) lines.push(detail); }}), {sessions} = await w.controller.enqueue(jobs(2), 'fill');
  const real = w.store.claim, refuse = why => { w.store.claim = async (address, ...rest) => (address === url(1) ? {ok: false, why} : real(address, ...rest)); };
  refuse('not-read');
  assert.deepEqual((await w.poll()).jobs.map(job => job.session), [sessions[0]]);
  await w.poll();
  refuse('other-run');
  await w.poll();
  assert.deepEqual(lines, [{session: sessions[1], why: 'not-read'}, {session: sessions[1], why: 'other-run'}]);
});

test('the store names why it refuses a claim', async () => {
  const w = world(), {sessions: [session]} = await w.controller.enqueue(jobs(1), 'fill');
  assert.deepEqual([await w.store.claim(url(5), session, 'o1'), await w.store.claim(url(0), 'another', 'o1'), await w.store.claim(url(0), session, '')].map(each => each.why), ['not-read', 'other-run', 'no-browser']);
  assert.equal((await w.store.claim(url(0), session, 'o1')).ok, true);
  assert.equal((await w.store.claim(url(0), session, 'o2')).why, 'other-browser');
});

test('one job whose claim fails waits for the next poll; the others open now', async () => {
  let fail = true;
  const w = world({hook: async (what, args) => { if (fail && what === 'applications.set_section' && args.app_id === url(1) && /preflight/.test(args.markdown)) throw new Error('busy'); }});
  await w.controller.enqueue(jobs(3), 'fill');
  assert.deepEqual((await w.poll()).jobs.map(job => job.url.includes('/1')), [false, false]);
  fail = false;
  assert.ok((await w.poll()).jobs.some(job => job.url.includes('/1')), 'its place and its turn come back');
});

test('two presses at once on the same jobs, and the same address twice in one batch: one run per job', async () => {
  const w = world(), [first, second] = await Promise.all([w.controller.enqueue(jobs(3), 'fill'), w.controller.enqueue(jobs(3), 'fill')]);
  assert.deepEqual([w.records.size, new Set([...first.sessions, ...second.sessions]).size], [3, 3]);
  const twice = await w.controller.enqueue([...jobs(1, 7), ...jobs(1, 7)], 'fill');
  assert.deepEqual(twice.outcomes.map(each => each.status), ['started', 'busy']);
  const polled = await w.poll();
  assert.equal(new Set(polled.jobs.map(job => job.session)).size, polled.jobs.length);
  assert.equal(polled.jobs.length, 4);
});

test('twelve queued jobs: ten open, in order; the other two when a place is free', async () => {
  const w = world();
  await w.controller.enqueue(jobs(10), 'fill');
  for (const i of [10, 11]) { await w.store.queue(url(i), `late-${i}`, 'fill', {mode: 'fill', chosenAt: 'c1'}); w.terminals.startForm({id: `late-${i}`, url: url(i)}).background = {mode: 'fill', state: 'queued'}; }
  assert.equal((await w.poll()).jobs.length, 10);
  assert.deepEqual([w.state(10).state, w.state(11).state], ['queued', 'queued']);
});

test('Full automation: every item carries its own mode and confirmation', async () => {
  const w = world({mode: 'auto'});
  await w.controller.enqueue(jobs(4), 'auto', {mode: 'auto', chosenAt: 'c2', autoConfirmedAt: 'a2'});
  assert.deepEqual(w.states().map(([, state]) => [state.mode, state.autoConfirmedAt]), Array(4).fill(['auto', 'a2']));
});

for (const [name, stopIt] of [['the batch card\'s Stop', (w, stopper) => stopper.abort()], ['Cancel all', w => w.controller.queueing().stop()]]) {
  test(`${name} while the jobs are being queued: no row, no browser call, nothing opens afterwards`, async () => {
    const stopper = new AbortController();
    let writes = 0;
    const w = world({hook: async what => { if (what === 'applications.set_section' && ++writes === 2) stopIt(w, stopper); }});
    const result = await w.controller.enqueue(jobs(5), 'fill', null, null, {signal: stopper.signal});
    assert.deepEqual([result.ok, result.stopped, result.outcomes.map(each => each.status)], [false, true, Array(5).fill('not-started')]);
    assert.deepEqual([w.records.size, w.woken(), (await w.poll()).jobs], [0, 0, []]);
    assert.ok(w.states().every(([, state]) => state.reason === 'cancelled'), 'each run it had written is ended in the store');
    assert.equal((await w.controller.enqueue(jobs(5), 'fill')).sessions.length, 5, 'a later press starts them');
  });
}

test('a batch waiting behind another turn is stopped before it asks the store', async () => {
  const w = world(), first = w.controller.enqueue(jobs(2), 'fill'), second = w.controller.enqueue(jobs(2, 5), 'fill');
  await turn(); w.controller.queueing().stop();
  await first;
  assert.deepEqual([(await second).stopped, w.state(5), w.state(6)], [true, null, null]);
});

for (const [name, mark] of [['Cancel', item => { item.cancelling = true; }], ['Stop', item => { item.stuck = 'stopped'; }]]) {
  test(`${name} on one form while the claims are out: that form is not handed to the browser`, async () => {
    let marked = false;
    const w = world({hook: async what => { if (!marked && what === 'applications.set_section' && w.woken()) { marked = true; mark([...w.records.values()][1]); } }});
    await w.controller.enqueue(jobs(3), 'fill');
    assert.deepEqual((await w.poll()).jobs.map(job => job.url.includes('/1')), [false, false]);
  });
}
