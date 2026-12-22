// A site's check solved in the app: the same application goes on (registered by journeys.test.js).
// Why (owner, 21 Dec 2026: "we should do all the things (even solving a captcha) within app"): the row asks for the person with the live page clickable; they solve it, the same session fills on,
// and what is ready then waits for their own Submit.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {sessionCard} from '../renderer/live-card.js';
import * as review from '../lib/review.js';
import {askedItems} from '../renderer/asked-items.js';
import fs from 'node:fs';
import vm from 'node:vm';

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
  return {tell: payload => controller.handle({owner: 'o1', session: 's1', ...payload}), run: () => records.get('s1'), confirmed: humanAt => controller.outcome({session: 's1', owner: 'o1', humanAt}, true)};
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
// Through the extension's own hand-over and "Check again" (background-apply.js) against the app's controller: only Chrome and the page-kind AI are stand-ins.
test('scenario: a job handed over at a site\'s check says so on its page, and "Check again" goes on once it is passed', async t => {
  const {tell, run} = await held('fill'), attributes = new Map([['data-jobadabra-page', 'posting']]), had = [globalThis.chrome, globalThis.document];
  const url = 'https://jobs.example.test/held#jobpilotto-fill=s1', row = {session: 's1', mode: 'fill', tab: 7, window: 3, url, manualRequired: false}, read = [];
  const local = {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional', backgroundApplySessions: {s1: row}}, session = {'session:7': 's1'};
  const area = store => ({get: async keys => Object.fromEntries([keys].flat().filter(name => name in store).map(name => [name, store[name]])), set: async value => { Object.assign(store, value); }, remove: async () => {}});
  globalThis.document = {documentElement: {setAttribute: (name, value) => attributes.set(name, value), getAttribute: name => attributes.get(name) ?? null, removeAttribute: name => attributes.delete(name)}};
  globalThis.chrome = {storage: {local: area(local), session: area(session)}, tabs: {get: async () => ({id: 7, url, windowId: 3, status: 'complete'}), sendMessage: async () => {}},
    scripting: {executeScript: async ({func, args = []}) => [{frameId: 0, documentId: 'd1', result: await func(...args)}]}};
  t.mock.method(globalThis, 'fetch', async (to, init) => {
    const answer = String(to).endsWith('/extension/background-apply') ? await tell(JSON.parse(init.body)) : {ok: true};
    return {ok: true, status: 200, json: async () => answer};
  });
  const said = () => [sessionCard(run()).kind, attributes.get('data-jobadabra-needs') || ''];
  let wall = true;
  try {
    const stop = await import('../../extension/stop-state.js'), wasStopped = stop.isStopped();
    stop.restart();   // an earlier journey may have left the extension stopped (module state): this one starts it as the person does, and gives it back
    t.after(() => { if (wasStopped) stop.markStopped(Date.now()); });   // clock: relative the extension's Stop stamp is only compared with zero
    const {backgroundPage, backgroundCheckAgain, setBackgroundReader} = await import('../../extension/background-apply.js?site-check');   // its own copy: it keeps the first Chrome it saw, and earlier journeys have theirs
    setBackgroundReader({askKind: async () => ({botCheck: wall}), readAgain: async () => { read.push(wall); }});
    assert.equal(await backgroundPage(7, 'no-form', true), true);
    assert.deepEqual([said(), attributes.has('data-jobadabra-page')], [['check', 'Solve this site’s check'], false]);
    assert.equal(await backgroundCheckAgain(7), true);
    assert.deepEqual([said(), read], [['check', 'Solve this site’s check'], []], 'the check stands: still said, nothing read or typed behind it');
    const readBegan = Date.now() - 1;   // clock: relative a page read that began while the wall stood
    wall = false;
    assert.equal(await backgroundCheckAgain(7), true);
    assert.deepEqual([said(), read], [['filling', ''], [false]]);
    // Why (22 Dec 2026, main red, run 50911593582): that read answers only now, after the pass; it must not hold the passed page again.
    await backgroundPage(7, 'no-form', true, readBegan);
    assert.deepEqual(said(), ['filling', ''], 'a read begun before the pass holds nothing');
    // A hand-over that began before that pass and arrives after it is dropped: it must not put the line back.
    local.backgroundApplySessions.s1.resumedAt = Date.now() + 60_000;   // clock: relative the extension's own real clock decides a late hand-over (resumedAt against its start)
    await backgroundPage(7, 'no-form', true);
    assert.deepEqual(said(), ['filling', '']);
  } finally { [globalThis.chrome, globalThis.document] = had; }
});

// Why (22 Dec 2026, owner live on 0.9.87, A148/A151): after the Send the site's check is the check's card, and a check the site could not verify is "not sent", never "was it sent?".
test('scenario: a check after the Send is the check\'s card; a check the site could not verify says it was not sent', async () => {
  const {tell, run} = await held('fill');
  await tell({action: 'manual', reason: 'captcha_runtime'});
  assert.equal(sessionCard(run()).kind, 'check');
  await tell({action: 'manual', reason: 'submission_outcome_unknown', afterPress: 'check_failed', afterAt: 1});
  const card = sessionCard(run());
  assert.match(card.note, /It was not sent\. The site could not verify the check/);
  assert.equal(run().background.afterPress, 'check_failed', 'kept for the drawer and the row');
});

// Why (A166, owner live on 0.9.89, 22 Dec 2026: "the 'Click you are a human' not showed/detected in the drawer"; approved the render "Yes, ship it (Recommended)"): a check on the
// form before any Send reaches the app as one fixed flag, never as a question, the form is not ready while it stands, and the drawer's first step is the check.
test('scenario: a site check on the form before Send is the drawer\'s first step, with the question left under it', async () => {
  const {run} = await held('auto');
  review._reset();
  const sessions = [{id: 's1', url: 'https://jobs.example.test/held', company: 'Example'}];
  review.report(sessions, {url: 'https://jobs.example.test/held', session: 's1', left: 2, total: 5, watch: [], check: true, missing: ['Notice period'], pending: ['Notice period']});
  const form = review.allStates().find(state => state.id === 's1');
  assert.deepEqual([form.check, form.ready, askedItems(form).map(one => one.label)], [true, false, ['Notice period']], 'counted, never ready, never a question');
  const card = sessionCard({...run(), background: {...run().background, state: 'ready_for_review'}}, {facts: {left: [{label: 'Notice period'}], fields: 5, filled: 3}, asks: 1, check: form.check});
  assert.deepEqual([card.kind, card.title, card.names], ['check', 'Solve the site’s check', 1]);
  review._reset();
});

// Why (A171, 22 Dec 2026, owner live: "Send pressed 03:10 PM" though that press was refused and the 03:12 one went through): the window gets the time of the press that counted.
test('scenario: the person\'s own confirmed press is the time the drawer is given', async () => {
  const {run, confirmed} = await held('fill'), pressedAt = 1e12;
  await confirmed(pressedAt);
  assert.deepEqual([run().background.state, run().background.humanSubmittedAt], ['receipt_confirmed', pressedAt]);
});

// Why (owner live, 22 Dec 2026, 0.9.93: the drawer listed "Confirm you are not a robot" as question 4, with no check step): a tab's next page injects the panel's files again into the same document,
// the panel keeps the reader it first took, and its report asks the second one which row is the check. A stand-in document holding only a robot check; no jsdom (this job installs desktop only).
test('scenario: a panel reader injected twice still knows its check, so the report says `check` and not a question', () => {
  const frame = {getClientRects: () => [{}]}, holder = {querySelector: selector => (selector === 'iframe' ? frame : null)};
  const answer = {value: '', parentElement: holder, closest: () => holder};
  const document = {querySelectorAll: selector => (selector.includes('captcha-response') ? [answer] : []), querySelector: () => null, getElementById: () => null};
  const none = () => [], window = {document, __jobadabraReadBack: {customSelects: none}, __jobadabraCoverage: {unread: none, answered: () => false}};
  const page = vm.createContext({window, document, getComputedStyle: () => ({visibility: 'visible'})});
  const read = file => vm.runInContext(fs.readFileSync(new URL(`../../extension/${file}`, import.meta.url), 'utf8'), page);
  read('panel-form.js');
  const {fields} = window.__jobadabraPanelForm;   // as review.js takes it, once
  read('panel-form.js');
  const [check] = fields();
  assert.equal(check.label, 'Confirm you are not a robot');
  assert.equal(window.__jobadabraPanelForm.isSyntheticCaptcha(check), true);
});
