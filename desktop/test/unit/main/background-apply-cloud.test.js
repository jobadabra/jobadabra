// The controller's side of the cloud hand-over (lib/background-apply-cloud.js, cs 4/4): over the real store, which items the cloud may hold, the move of one, and the site's outcome written back with its mail and
// its words. Guard: safety (an item sent is never acted on by the Mac again; a receipt is never overwritten).
import {pressedForm, pressedMoved} from '../../../renderer/ready-groups.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createCloudSide} from '../../../lib/background-apply-cloud.js';

const config = {mode: 'auto', chosenAt: '2026-10-27T10:00:00Z', autoConfirmedAt: '2026-10-27T10:00:01Z', auto: {waitMin: 0}};
function rig() {
  let id = 0;
  const apps = new Map(), sections = new Map(), events = [], notices = [], mails = [], away = [], cached = [], closed = [];
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications') {
      if (method === 'get') return apps.get(args.url) || null;
      if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
      if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${++id}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const store = createBackgroundApplyStore({}, {call, now: () => 1, realNow: () => 1, uuid: () => `attempt-${++id}`});
  const make = (name, mode = 'auto') => { const job = {id: `job-${name}`, url: `https://jobs.example.test/${name}`, stage: 'Kit ready', company: 'Fictional'}; apps.set(job.url, job); sections.set(`${job.id}:📝 Application kit`, '```json\n{"eligible":true,"answers":[]}\n```'); return {job, mode}; };
  const records = new Map(), own = new Set();
  const terminals = {startForm: item => { const row = {...item, background: {}}; records.set(item.id, row); return row; }, report: () => {}, list: () => [...records.values()], byUrl: url => [...records.values()].find(row => row.url === url) || null};
  const side = createCloudSide({store, terminals, serial: work => work(), cache: (item, state) => cached.push([item.id, state.state]), itemFor: session => records.get(session) || null, closeSession: async session => { closed.push(session); return true; },
    notify: (title, body, target, kind) => notices.push([kind, session(target)]), tellAway: (item, note) => away.push([item.id, note]), applied: () => ({add: row => mails.push(row.id)}), log: () => {}, now: () => 1, ownFile: url => own.has(url)});
  const session = target => target?.session;
  const add = async (name, mode = 'auto') => { const {job} = make(name); const row = await store.queue(job.url, `s-${name}`, mode, {...config, mode}); records.set(row.session, {id: row.session, url: job.url, title: `Job ${name}`, company: 'Fictional', background: {mode}}); return row; };
  return {store, side, add, notices, mails, away, cached, closed, records, apps, own};
}

test('only Full automation items before their press are candidates; a sent one stays one for the next send', async () => {
  const r = rig();
  const auto = await r.add('a'), fill = await r.add('f', 'fill'), stopped = await r.add('s');
  await r.store.handoff(r.records.get(stopped.session).url, stopped.session, '', 'stopped');
  assert.deepEqual((await r.side.candidates()).map(entry => entry.session), [auto.session]);
  assert.equal((await r.side.send(auto.session)).state, 'cloud');
  assert.deepEqual((await r.side.candidates()).map(entry => [entry.session, entry.state.state]), [[auto.session, 'cloud']]);
  assert.equal(await r.side.send(fill.session), null, 'a Fill item never goes');
  assert.deepEqual(r.cached, [[auto.session, 'cloud']], 'the Sessions record follows the store');
});

test('a job with a file the person chose by hand stays on this computer: the server would send the kit\'s CV in its place', async () => {
  const r = rig(), a = await r.add('a'), b = await r.add('b'), {url} = r.records.get(a.session);
  r.own.add(url);
  assert.deepEqual((await r.side.candidates()).map(entry => entry.session), [b.session]);
  assert.equal(await r.side.send(a.session), null);
  assert.equal((await r.store.read(url)).state, 'queued', 'left as it was, for the Mac');
  r.records.delete(a.session);
  assert.equal(await r.side.adopt({session: 'next', url, title: 'Job a', company: 'Fictional'}, config), null, 'nor in a scheduled run');
  await r.side.send(b.session); r.own.add(r.records.get(b.session).url);
  assert.deepEqual((await r.side.candidates()).map(entry => entry.session), [b.session], 'one already sent is still followed');
});

test('a receipt from the cloud: the item\'s end, the applied mail; a hand-off: the person is told, once, in plain words', async () => {
  const r = rig();
  const a = await r.add('a'), b = await r.add('b'), c = await r.add('c');
  for (const row of [a, b, c]) await r.side.send(row.session);
  assert.equal((await r.side.take(a.session, {state: 'submitted', attempt: 'att'})).state, 'receipt_confirmed');
  assert.deepEqual(r.mails, [a.session]);
  assert.match((await r.side.take(b.session, {state: 'not_submitted', reason: 'captcha_runtime'})).state, /^(needs_user_handoff|manual_submit_required)$/, 'the store\'s own hand-off state');
  assert.equal((await r.side.take(c.session, {state: 'unknown'})).reason, 'submission_outcome_unknown');
  assert.deepEqual(r.notices, [['warn', b.session], ['warn', c.session]]);
  assert.deepEqual(r.away.map(([session]) => session), [b.session, c.session]);
  assert.equal(await r.side.take(a.session, {state: 'not_submitted', reason: 'needs_user'}), null, 'a receipt is final');
  assert.equal(r.mails.length, 1);
});

test('a send put back, and the local tab closed only on the cloud\'s start', async () => {
  const r = rig();
  const a = await r.add('a');
  await r.side.send(a.session);
  assert.equal((await r.side.unsend(a.session)).state, 'queued');
  assert.equal((await r.side.candidates()).length, 1);
  assert.deepEqual(r.closed, []);
  assert.equal(await r.side.closeLocal(a.session), true);
  assert.deepEqual(r.closed, [a.session]);
});

// The controller itself (lib/background-apply-controller.js): a cloud item is left alone by the poll, and the person's Stop on it also reaches the cloud.
test('the poll leaves a cloud item alone, and the person\'s Stop on it stops that job in the cloud too', async () => {
  const {createBackgroundApplyController} = await import('../../../lib/background-apply-controller.js');
  const {keepCloudAuto} = await import('../../../lib/cloud-auto.js');
  const states = {a: {session: 'a', mode: 'auto', chosenAt: 'c1', state: 'cloud', was: 'filling', owner: 'o1', cloudAt: 1}}, handed = [], claimed = [], stopped = [], storage = {};
  const item = id => ({id, url: `https://jobs.example.test/${id}`, background: {}, outcome: ''});
  const controller = createBackgroundApplyController(storage, {
    store: {read: async address => states[address.split('/').pop()], claim: async session => { claimed.push(session); return {ok: false}; },
      handoff: async (_address, session, _owner, reason) => { handed.push(reason); states[session] = {...states[session], state: 'needs_user_handoff', manualOverride: true, reason}; return states[session]; }},
    browser: {start: async () => ({owner: 'o1'})}, terminals: {list: () => [item('a')], record: id => (id === 'a' ? item('a') : null), report: () => {}},
    config: () => ({mode: 'auto', chosenAt: 'c1', auto: {waitMin: 1}}), token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  keepCloudAuto(storage, {stopFor: session => { stopped.push(session); return true; }});
  const polled = await controller.handle({action: 'poll', owner: 'o1'});
  assert.deepEqual([polled.jobs, polled.checks, claimed], [[], [], []], 'nothing for the Mac to do with it');
  assert.equal((await controller.stopOne('a'))?.reason, 'stopped');
  // after an app restart nothing is cached (no poll ran): the Stop still reaches the cloud (code review of cs 4/4)
  const fresh = createBackgroundApplyController(storage, {store: {read: async () => states.a, handoff: async (_a, session, _o, reason) => ({...states.a, state: 'needs_user_handoff', reason})}, browser: {start: async () => ({owner: 'o1'}), closeSession: async () => true},
    terminals: {list: () => [item('a')], record: id => (id === 'a' ? item('a') : null), report: () => {}}, config: () => ({mode: 'auto', chosenAt: 'c1', auto: {waitMin: 1}}), token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  states.a = {...states.a, state: 'cloud', manualOverride: false};
  stopped.length = 0;
  await fresh.cancel('a');
  assert.deepEqual(stopped, ['a'], 'Cancel after a restart');
  assert.deepEqual([handed, stopped], [['stopped'], ['a']]);
});

// Why (#3815): "the store write failed" must not look like "not a cloud item any more": cloud-auto drops an outcome on null and keeps it on a retry answer.
test('a failed store write answers retry, not null; an item the store no longer holds still answers null', async () => {
  const r = rig();
  const a = await r.add('a'), gone = await r.add('g');
  await r.side.send(a.session);
  const real = r.store.fromCloud;
  let down = true;
  r.store.fromCloud = (...args) => (down ? Promise.reject(new Error('store down')) : real(...args));
  assert.deepEqual(await r.side.take(a.session, {state: 'submitted', attempt: 'att'}), {ok: false, retry: true});
  assert.deepEqual(r.mails, [], 'nothing is recorded or mailed from a failed write');
  down = false;
  assert.equal((await r.side.take(a.session, {state: 'submitted', attempt: 'att'})).state, 'receipt_confirmed', 'the same outcome written on the next try');
  assert.equal(await r.side.take(gone.session, {state: 'submitted', attempt: 'att'}), null, 'never sent: not a cloud item');
  r.records.delete(a.session);
  assert.equal(await r.side.take(a.session, {state: 'submitted', attempt: 'att'}), null, 'no session record: gone');
});

// Why (#3815, Gitar): a job deleted while it is out in the cloud has no Application record: the write can never work, so the outcome is dropped (null), not retried for ever.
test('an outcome for a job whose Application record is gone is dropped, not retried', async () => {
  const r = rig();
  const a = await r.add('a');
  await r.side.send(a.session);
  r.apps.delete(r.records.get(a.session).url);
  assert.equal(await r.side.take(a.session, {state: 'submitted', attempt: 'att'}), null);
  assert.deepEqual(r.mails, []);
});

test('a Send on a form our server keeps open is written before it leaves: never filled again until the site says nothing was sent', async () => {
  const r = rig(), row = await r.add('h', 'fill'), {url} = r.records.get(row.session);
  await r.store.handoff(url, row.session, '', 'filled_on_server');
  assert.equal(r.store.mayCarryOn(await r.store.read(url)), true, 'before the press, Continue may fill it here');
  assert.equal((await r.side.heldPress(row.session, 'held_press')).reason, 'submission_outcome_unknown');
  assert.equal(r.store.mayCarryOn(await r.store.read(url)), false, 'a job that may have been sent is not filled again');
  assert.ok(await r.side.heldPress(row.session, 'held_press'), 'a second Send, after the server said nothing had gone');
  const back = await r.side.heldPress(row.session, 'held_back');
  assert.deepEqual([back.reason, back.cloudAt, back.heldWas, r.store.mayCarryOn(back)], ['filled_on_server', undefined, undefined, true]);
  await r.side.heldPress(row.session, 'held_press');
  assert.equal((await r.side.take(row.session, {state: 'submitted', attempt: 'run-1'})).state, 'receipt_confirmed');
  assert.deepEqual(r.mails, [], 'their own Send: no "applied for you" mail');
  assert.equal(await r.side.heldPress(row.session, 'held_back'), null, 'a confirmed send is final');
});

test('what the page was after that Send is kept with it: moved on is Sent, not confirmed; the form still there is the person\'s; a later word replaces it', async () => {
  const r = rig(), row = await r.add('m', 'fill'), {url} = r.records.get(row.session);
  await r.store.handoff(url, row.session, '', 'filled_on_server');
  assert.equal(pressedMoved(await r.side.heldPress(row.session, 'held_moved')), true, 'also when this computer never saw the press');
  assert.equal(pressedMoved(await r.store.read(url)), true, 'after a restart too');
  assert.equal(pressedForm(await r.side.heldPress(row.session, 'held_form')), true);
  assert.equal(r.store.mayCarryOn(await r.store.read(url)), false);
  const back = await r.side.heldPress(row.session, 'held_back');
  assert.deepEqual([back.reason, back.afterPress, back.afterAt], ['filled_on_server', undefined, undefined]);
});

test('after "It was not sent" our server never presses that form again', async () => {
  const r = rig(), row = await r.add('n', 'fill'), {url} = r.records.get(row.session);
  await r.store.handoff(url, row.session, '', 'filled_on_server');
  await r.side.heldPress(row.session, 'held_press');
  assert.equal((await r.store.notSent(url)).reason, 'not_sent');
  assert.equal(await r.side.heldPress(row.session, 'held_press'), null);
});

// Why (24 Dec 2026, seen live): a job its person had marked "It was not sent" was queued for our server, then refused without a word, and stayed queued with no owner.
test('a run that only fills takes a job marked "It was not sent"; a run that sends never does, and leaves no mark behind', async () => {
  const r = rig(), {url} = r.records.get((await r.add('a')).session), run = (session, mode) => r.side.adopt({session, url, title: 'Job a', company: 'Fictional'}, {...config, mode}), first = 's-a';
  await r.store.handoff(url, first, '', 'submission_outcome_unknown'); await r.store.notSent(url, first);
  r.records.delete(first);
  assert.equal(await run('send', 'auto'), null);
  assert.notEqual((await r.store.read(url)).state, 'queued');
  const filled = await run('fill', 'fill');
  assert.deepEqual([filled?.state, filled?.mode], ['cloud', 'fill']);
});

test('a job limited to filling (a robot check seen on it) is filled by our server, never sent by it', async () => {
  const r = rig(), {url} = r.records.get((await r.add('a')).session), run = (session, mode) => r.side.adopt({session, url, title: 'Job a', company: 'Fictional'}, {...config, mode});
  r.records.clear(); await r.store.handoff(url, 's-a', '', 'stopped');
  r.apps.get(url).apply_readiness = JSON.stringify({maxAutomation: 'background'});
  assert.equal(await run('send', 'auto'), null);
  assert.equal((await run('fill', 'fill'))?.state, 'cloud');
});

test('a mark left by a run nobody has is taken back at the next press; one that is still here is kept', async () => {
  const r = rig(), row = await r.add('a', 'fill'), {url} = r.records.get(row.session), run = session => r.side.adopt({session, url, title: 'Job a', company: 'Fictional'}, {...config, mode: 'fill'});
  assert.equal(await run('next'), null, 'its session is open here');
  r.records.delete(row.session);
  assert.equal((await run('next'))?.state, 'cloud');
});
