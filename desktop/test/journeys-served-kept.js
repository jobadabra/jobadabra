// Journey (A118): a form our servers filled is kept here; Continue reopens it in its own session from that copy, to wait for the person's Send. Made-up data, the real store and continue step.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createCloudSide} from '../lib/background-apply-cloud.js';
import {continueApplication} from '../lib/continue-application.js';
import {createFormKeeper} from '../lib/kept-forms-keeper.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {refillMode} from '../lib/refill-mode.js';

const JOB = 'https://jobs.example.test/harbor';

test('journey: filled on our servers, then Continue fills it here from the kept copy and nothing is sent (A118)', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'served-journey-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const app = {id: 'app-1', url: JOB, stage: 'Kit ready', company: 'Harbor'}, sections = new Map([['app-1:📝 Application kit', 'kit']]), events = [];
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${events.length}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const store = createBackgroundApplyStore({}, {call, now: () => 1, realNow: () => 1, uuid: () => 'attempt-1'});
  const keeper = createFormKeeper({kept: createKeptForms(dir), page: async () => null, send: async () => {}, log: () => {}});
  const records = new Map();
  const terminals = {list: () => [...records.values()], byUrl: () => null, report: () => {}, startForm: ({id, url}) => { records.set(id, {id, url, background: {}}); return records.get(id); }};
  const side = createCloudSide({store, terminals, serial: work => work(), cache: (item, state) => { item.background = {mode: state.mode, state: state.state, reason: state.reason}; }, itemFor: id => records.get(id) || null,
    closeSession: async () => true, notify: () => {}, tellAway: () => {}, applied: () => ({add: () => {}}), log: () => {}, keeper});
  const handoff = {url: `${JOB}/step-2`, snapshot: {fields: [{id: 'salary', type: 'text', label: 'Salary', value: '120000'}]}, night: {answers: [{field: 'why', label: 'Why us?', answer: {field: 'why', value: 'On call.', use: 'fill'}}]}};
  assert.ok(await side.adoptFilled({session: 's1', url: JOB, title: 'SRE', company: 'Harbor'}, {mode: 'fill', chosenAt: '2026-12-22T08:00:00Z', reason: 'filled_on_server'}, {until: 1}, handoff));
  assert.equal(records.get('s1').background.server.saved, true);
  const kept = await store.read(JOB), reopened = [];
  const controller = {canQueue: async () => ({ok: true}), heldParts: {store, keeper, browser: () => ({sessionsWithPage: async () => new Set()}), reopen: async (item, state) => reopened.push(state), lastRun: () => null}};
  const result = await continueApplication({id: 's1', url: JOB, title: 'SRE', company: 'Harbor'}, {kept, refill: refillMode(kept), controller, fresh: async () => assert.fail('never a new, empty form')});
  assert.equal(keeper.has('s1', JOB), true);
  assert.deepEqual([result.how, result.mode, reopened.map(state => [state.state, state.session, state.autoConfirmedAt])], ['kept', 'fill', [['queued', 's1', '']]]);
  await store.handoff(JOB, 's1', '', 'filled_on_server');
  const cancelled = await store.handoff(JOB, 's1', '', 'cancelled');
  assert.equal(cancelled.reason, 'cancelled');
  keeper.settle('s1', cancelled);
  assert.equal(keeper.has('s1', JOB), false);
});

test('journey: marking the job applied or dismissing it on Jobs, or in its card, deletes the kept copy (A118)', async t => {
  const terminals = await import('../lib/terminals.js');
  const {dropServed, sessionSubmitted} = await import('../lib/server-env.js');
  const {setServedCopyGone} = await import('../lib/server-hooks.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'served-gone-'));
  t.after(() => { setServedCopyGone(() => {}); fs.rmSync(dir, {recursive: true, force: true}); });
  const keeper = createFormKeeper({kept: createKeptForms(dir), page: async () => null, send: async () => {}, log: () => {}});
  setServedCopyGone(id => keeper.forget(id));
  for (const [name, end] of [['applied', sessionSubmitted], ['dismissed', dropServed]]) {
    const url = `${JOB}-${name}`, session = terminals.startForm({id: `s-${name}`, url, title: 'SRE', company: 'Harbor'});
    assert.ok(keeper.keepServed(session.id, url, {url, snapshot: {fields: [{id: 'salary', type: 'text', value: '1'}]}}));
    terminals.record(session.id).background = {server: {saved: true}};
    end(url);
    assert.deepEqual([keeper.has(session.id, url), terminals.list().some(each => each.id === session.id)], [false, false], name);
  }
  // Dismiss job in the card and Cancel application write 'cancelled' on the handed run: the keeper drops the copy on that state.
  keeper.keepServed('s-c', JOB, {url: JOB, snapshot: {fields: [{id: 'salary', type: 'text', value: '1'}]}});
  keeper.settle('s-c', {state: 'needs_user_handoff', manualOverride: true, reason: 'cancelled'});
  assert.equal(keeper.has('s-c', JOB), false);
});
