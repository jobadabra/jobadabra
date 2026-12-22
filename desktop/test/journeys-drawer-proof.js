// Journey, registered by journeys.test.js: a Full automation form is Ready after the person answers its salary in the app, and sends after its wait. The page stars the box's label and the question
// does not (A168, run 50981394878: the answer was never proven and the form was handed back). Real store, controller, keeper and kept forms; the page is faked at its read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {createFormKeeper} from '../lib/kept-forms-keeper.js';
import {sessionTabUrl} from '../lib/session-tab.js';

const JOB = 'https://jobs.example.test/drawer';

async function run(t, typed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drawer-proof-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const app = {id: 'app', url: JOB, stage: 'Kit ready', fit: 90}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map(), lines = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events;
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let time = Date.parse('2026-12-22T05:32:00Z'), salary = '';
  const log = (...line) => lines.push(line), kept = createKeptForms(dir, {now: () => time});
  const read = async () => ({url: sessionTabUrl(JOB, 'session1'), snapshot: {fields: [{id: 'salary', type: 'number', label: 'Salary *', value: salary, ...(salary ? {ours: true} : {})}], files: []}});
  const keeper = createFormKeeper({kept, page: async () => 'ws://held', send: async () => {}, read, readEdit: read, log});
  const store = createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(time).toISOString()}; records.set(item.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store, keeper, now: () => time, started: 0, config: () => ({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 5}}), uuid: () => 'session1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'owner'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log});
  const check = async () => {
    const proof = await controller.judgment({background: {owner: 'owner', session: 'session1'}, sketch: {page: 'the only step'}}, {answer: 'ready', step: 'final', submitControl: 'Send', confidence: 1, botCheck: false});
    return controller.handle({action: 'ready', owner: 'owner', session: 'session1', ...proof, requiredComplete: true, pageCurrent: true, safe: true, factsOnly: true});
  };
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'owner'});
  await keeper.snap({id: 'session1', url: JOB, background: {state: 'filling'}});
  kept.noteAsked(sessionTabUrl(JOB, 'session1'), {asked: [{field: 'salary', label: 'Salary', answer: {value: ''}}], facts: []}, JOB);
  kept.answerMine('session1', 'Salary', '85000');   // lib/answer-keeping.js: an answer for this application only
  salary = typed;   // what the page holds when it is checked
  await check();
  time += 6 * 60000;
  return {permit: await check(), lines};
}

test('journey: Full automation sends the form whose salary the person answered in the app, although the page stars its label', async t => {
  const {permit} = await run(t, '85000');
  assert.equal(permit.submit, true, JSON.stringify(permit));
});

test('journey: a page holding another amount than the answer is not sent, and the log names the field and no value', async t => {
  const {permit, lines} = await run(t, '12');
  assert.notEqual(permit.submit, true);
  const held = lines.find(line => line[1] === 'send held: not proven theirs');
  assert.deepEqual(held?.[2].fields, ['salary']);
  assert.doesNotMatch(JSON.stringify(held), /85000|Salary \*|"12"/);
});
