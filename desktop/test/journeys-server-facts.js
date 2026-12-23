// Journey (A270). Guard: data — what our server told of a form (why it stopped, until when it is kept, that its answers are saved here) stays on the job's record through every later state.
// Seen live, 23 Dec 2026 (A270): the next look at the state rewrote the record without it, so the card gave no reason and no Continue. The real controller and store; the engine call and the browser are stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createFormKeeper} from '../lib/kept-forms-keeper.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {fillAgain} from '../lib/fill-again.js';
import {liveButtons, liveCard} from '../renderer/live-card.js';

const url = 'https://jobs.example.test/engineer', NOW = Date.parse('2026-12-23T10:00:00Z'), job = {session: 's1', url, title: 'Engineer', company: 'Example Co'}, config = {mode: 'fill', chosenAt: 'c1'};
const FILLED = {url, snapshot: {fields: [{id: 'salary', type: 'text', label: 'Salary', value: '120000'}], files: []}};

function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-facts-')), app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', 'kit']]), records = new Map(), told = [];
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return null; }
    if (entity === 'events' && method === 'list') return [];
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: at => [...records.values()].find(each => each.url === at) || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id), clearStuck: () => {},
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const keeper = createFormKeeper({kept: createKeptForms(dir, {now: () => NOW}), page: async () => null, send: async () => {}, log: () => {}});
  const controller = createBackgroundApplyController({}, {store, keeper, terminals, uuid: () => 'new', started: NOW - 1000, now: () => NOW, stop: () => false, port: 1, token: () => 'fictional', log: () => {}, config: () => config,
    notify: (title, body, target, tone) => told.push([title, body, target?.view, tone]),
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: () => {}, closeSession: async () => true, sessionsWithPage: async () => new Set()}, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {controller, store, records, told, poll: () => controller.handle({action: 'poll', owner: 'o1'}), card: () => liveCard(records.get('s1').background)};
}

test('journey: the reason, the time and the saved answers are still there after the next looks at its state', async t => {
  const r = rig(t), server = {sentAt: 1, endedAt: 2, until: NOW + 3600000, why: 'answer', left: 2};
  assert.ok(await r.controller.cloud.adoptFilled(job, {...config, reason: 'server_needs_you'}, server, FILLED));
  await r.poll(); await r.poll();
  const {server: kept} = r.records.get('s1').background;
  assert.deepEqual({...kept, savedAt: 0}, {...server, saved: true, savedAt: 0});
  assert.match(r.card().note, /^2 required fields left\. The answers are saved on this computer/);
  assert.deepEqual(liveButtons(r.card()).row, ['fillAgain']);
});

test('journey: nothing filled there: Continue fills the same application here, from the start, and nothing is sent', async t => {
  const r = rig(t);
  assert.ok(await r.controller.cloud.adoptFilled(job, {...config, reason: 'server_needs_you'}, {until: NOW + 3600000, why: '', left: 0, empty: true}, null));
  r.controller.cloud.tellServed('s1');
  await r.poll();
  assert.deepEqual(r.told, [['Our servers could not fill this form', 'Engineer · Example Co', 'sessions', 'warn']]);
  assert.match(r.card().note, /^Nothing was filled\./);
  const result = await fillAgain(r.records.get('s1'), {controller: r.controller, read: at => r.store.read(at)}), run = await r.store.read(url);
  assert.deepEqual([result.ok, result.how, result.sessions, run.state, run.mode, r.records.size], [true, 'fresh', ['s1'], 'queued', 'fill', 1], result.error);
});
