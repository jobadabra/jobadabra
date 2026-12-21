// A site's check solved in the app: the same application goes on (registered by journeys.test.js).
// Why (owner, 21 Dec 2026: "we should do all the things (even solving a captcha) within app"): the row asks for the person with the live page clickable; they solve it, the same session fills on,
// and what is ready then waits for their own Submit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {sessionCard} from '../renderer/live-card.js';

// The controller and store over a fictional engine store, one job queued and taken by the browser. -> {tell, run}.
async function held(mode) {
  const url = 'https://jobs.example.test/held', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map(), events = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }, sessionFor: () => null};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => ({mode, chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}}), uuid: () => 's1', terminals,
    browser: {ready: () => true, start: async () => ({owner: 'o1'})}, stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  await controller.enqueue([app], mode);
  await controller.handle({action: 'poll', owner: 'o1'});
  return {tell: payload => controller.handle({owner: 'o1', session: 's1', ...payload}), run: () => records.get('s1')};
}

test('scenario: a site\'s check is solved in the app and the same application goes on, never to a Submit of ours', async () => {
  const {tell, run} = await held('auto'), card = () => sessionCard(run());
  await tell({action: 'manual', reason: 'captcha_runtime'});
  assert.deepEqual([card().kind, card().input], ['check', true], 'the row asks for the person, and their clicks reach the page');
  assert.equal((await tell({action: 'check-passed', solved: true})).ok, true);
  assert.deepEqual([card().kind, run().id, run().background.mode], ['filling', 's1', 'fill'], 'the same session fills on, no longer Full automation');
});

// Why (22 Dec 2026, via coordinator 27): a hand-over counted by mistake made a passed check "asked again" for good, and every later pass was refused.
test('scenario: a site\'s check asked twice and then passed still goes on', async () => {
  const {tell, run} = await held('fill');
  await tell({action: 'manual', reason: 'captcha_preflight'});
  await tell({action: 'check-still'});
  await tell({action: 'check-still'});
  assert.equal((await tell({action: 'check-passed', solved: false})).ok, true, 'the count never refuses a pass');
  assert.equal(run().background.manualOverride, false);
});

// Why (22 Dec 2026, the owner's QA): at a check the page kept our "Apply button detected. Redirecting…" mark, so nothing told the person it waited for them.
test('scenario: a job handed over at a site\'s check says so on its page, and the line leaves once the check is passed', async () => {
  const attributes = new Map([['data-jobadabra-page', 'posting']]), had = [globalThis.chrome, globalThis.document];
  globalThis.document = {documentElement: {setAttribute: (name, value) => attributes.set(name, value), getAttribute: name => attributes.get(name) ?? null, removeAttribute: name => attributes.delete(name)}};
  globalThis.chrome = {scripting: {executeScript: async ({func, args}) => [{result: func(...args)}]}};
  try {
    const {markCheck, clearCheckNeed} = await import('../../extension/page-mark.js');
    const {tell, run} = await held('fill');
    await tell({action: 'manual', reason: 'captcha_preflight'});
    await markCheck(1);
    assert.deepEqual([sessionCard(run()).kind, attributes.get('data-jobadabra-page'), attributes.get('data-jobadabra-needs')], ['check', undefined, 'Solve this site’s check']);
    await tell({action: 'check-passed', solved: true});
    await clearCheckNeed(1);
    assert.deepEqual([sessionCard(run()).kind, attributes.has('data-jobadabra-needs')], ['filling', false]);
  } finally { [globalThis.chrome, globalThis.document] = had; }
});
