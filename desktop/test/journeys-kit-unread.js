// A fill whose job's prepared answers cannot be read: the hidden run is handed to the person, saying nothing was filled, and nothing is permitted to be sent.
// Why (23 Dec 2026, Sentry APP-73, coordinator 27): every failed read counted as "no kit", so the form was filled without it, and Full automation could send it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {KIT_UNREAD, readKit} from '../../extension/kit-ask.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {nextStep} from '../renderer/next-step.js';
import {markOf} from '../renderer/step-mark.js';

test('journey: every read of the kit fails; the row says "Nothing filled" with Continue, and nothing was permitted to send', async () => {
  const silent = () => Promise.reject(Object.assign(new Error('NoAnswer: Notion did not answer'), {status: 502}));
  await assert.rejects(readKit(silent(), silent, {noApp: 'no app', wait: async () => {}}), {message: KIT_UNREAD, kitUnread: true});

  const url = 'https://jobs.example.test/kit-unread', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map();
  const call = async (_, entity, method, args) => ({'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => [], 'events.add': () => {}})[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(record.id, record); return record; }};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'o1'});
  await controller.handle({action: 'manual', owner: 'o1', session: 's1', reason: 'kit_unread'});

  const saved = await store.read(url);
  assert.deepEqual([saved.state, saved.reason, saved.submittedAt || 0], ['needs_user_handoff', 'kit_unread', 0]);
  const step = nextStep({background: saved}, {});
  assert.deepEqual([step[0], markOf(step).text], ['Continue', 'Nothing filled']);
});
