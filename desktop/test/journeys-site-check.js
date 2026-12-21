// A site's check solved in the app: the same application goes on (registered by journeys.test.js).
// Why (owner, 21 Dec 2026: "we should do all the things (even solving a captcha) within app"): the row asks for the person with the live page clickable; they solve it, the same session fills on,
// and what is ready then waits for their own Submit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {sessionCard} from '../renderer/live-card.js';

test('scenario: a site\'s check is solved in the app and the same application goes on, never to a Submit of ours', async () => {
  const url = 'https://jobs.example.test/held', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map(), events = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }, sessionFor: () => null};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'o1'});
  const tell = payload => controller.handle({owner: 'o1', session: 's1', ...payload}), card = () => sessionCard(records.get('s1'));
  await tell({action: 'manual', reason: 'captcha_runtime'});
  assert.deepEqual([card().kind, card().input], ['check', true], 'the row asks for the person, and their clicks reach the page');
  assert.equal((await tell({action: 'check-passed', solved: true})).ok, true);
  assert.deepEqual([card().kind, records.get('s1').id, records.get('s1').background.mode], ['filling', 's1', 'fill'], 'the same session fills on, no longer Full automation');
});

// Why (22 Dec 2026, via coordinator 27): a hand-over counted by mistake made a passed check "asked again" for good, and every later pass was refused.
test('scenario: a site\'s check asked twice and then passed still goes on', async () => {
  const url = 'https://jobs.example.test/asked', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map(), events = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }, sessionFor: () => null};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode: 'fill', chosenAt: 'chosen'}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], 'fill');
  await controller.handle({action: 'poll', owner: 'o1'});
  const tell = payload => controller.handle({owner: 'o1', session: 's1', ...payload});
  await tell({action: 'manual', reason: 'captcha_preflight'});
  await tell({action: 'check-still'});
  await tell({action: 'check-still'});
  assert.equal((await tell({action: 'check-passed', solved: false})).ok, true, 'the count never refuses a pass');
  assert.equal(records.get('s1').background.manualOverride, false);
});
