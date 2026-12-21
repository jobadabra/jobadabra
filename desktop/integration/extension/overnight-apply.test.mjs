// Ten Full automation sessions, five human handoffs and a cold restart on the next day. Only fictional pages can receive a press.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {at, capOf, clocked, CLOSE_MS, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {handoffOf} from '../../ready-fill/live.mjs';
import {createKeptForms} from '../../lib/kept-forms.js';
import {createFormKeeper} from '../../lib/kept-forms-keeper.js';
import {createBackgroundApplyController} from '../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../lib/background-apply-store.js';
import {markedSession} from '../../lib/session-tab.js';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {automaticPress, submissionPage} from '../../../extension/background-submit.js';

const TEST_MS = 60000;
const jobs = Array.from({length: 10}, (_, i) => ({id: 'job' + i, company: 'Fixture ' + i, title: 'Engineer',
  url: 'https://jobs.example.test/apply?job=' + i, stage: 'Kit ready', fit: 90}));
const fields = [{field: 'first', label: 'First name'}, {field: 'email', label: 'Email'}, {field: 'why', label: 'Why this role?'}];
const values = id => ['Ada ' + id, id + '@example.test', 'The work at ' + id];
const html = `<!doctype html><title>Application</title><form>
  <label for="first">First name</label><input required id="first">
  <label for="email">Email</label><input required id="email" type="email">
  <label for="why">Why this role?</label><textarea required id="why"></textarea>
  <button type="button">Record fixture</button></form>
  <script>window.receipts = []; document.querySelector('button').onclick = () => {
    if (document.querySelector('form').checkValidity()) window.receipts.push(Array.from(document.querySelectorAll('input,textarea'), e => e.value));
  };</script>`;
const scripts = ['page/submit-press.js', ...PAGE_FILES].map(file => fs.readFileSync(new URL('../../../extension/' + file, import.meta.url), 'utf8'));

// Stand-ins for engine RPC, terminal records and browser transport. Reload their data from disk alongside the real kept forms.
async function boot(t, dir, time, owner) {
  const now = () => time, file = path.join(dir, 'engine.json');
  const {sections, events, records} = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {sections: {}, events: [], records: {}};
  const call = async (_storage, entity, method, args) => {
    const key = args.app_id + ':' + args.name;
    switch (entity + '.' + method) {
      case 'applications.get': return jobs.find(job => job.url === args.url);
      case 'applications.section': return sections[key] ?? (args.name === '📝 Application kit' ? '```json\n{"eligible":true,"answers":[]}\n```' : '');
      case 'applications.set_section': sections[key] = args.markdown; return null;
      case 'events.list': return events;
      case 'events.add': events.push(args); return args;
      default: throw new Error('Unexpected RPC ' + entity + '.' + method);
    }
  };
  const store = createBackgroundApplyStore({}, {call, now, realNow: now});
  const kept = createKeptForms(path.join(dir, 'forms'), {now});
  at(owner + ' browser launch');
  const browser = await chromium.launch({timeout: capOf(TEST_MS)});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const context = await browser.newContext({serviceWorkers: 'block'});
  await context.route('**/*', route => route.request().resourceType() === 'document' && jobs.some(job => job.url === route.request().url())
    ? route.fulfill({contentType: 'text/html', body: html}) : route.abort());
  const tabs = new Map();
  let visible;
  const keeper = createFormKeeper({kept, page: async id => tabs.get(id)?.cdp, read: handoffOf});
  const terminals = {list: () => Object.values(records), byUrl: url => Object.values(records).find(item => item.url === url),
    record: id => records[id], report: () => {}, startForm: item => {
      records[item.id] = {...item, startedAt: new Date(time).toISOString()};
      return records[item.id];
    }};
  const chosenAt = new Date(time).toISOString();
  const controller = createBackgroundApplyController({}, {store, keeper, terminals, now, started: time,
    config: () => ({mode: 'auto', chosenAt, autoConfirmedAt: chosenAt, auto: {waitMin: 0}}),
    browser: {ready: () => true, start: async () => ({owner}), reveal: async id => {
      visible = tabs.get(id).page;
      await visible.bringToFront();
      return true;
    }}, applied: {add: () => {}}, reader: {busy: () => false, take: () => null, takeEnded: () => []},
    stop: () => false, port: 1, token: () => 'fixture', notify: () => {}, log: () => {}});
  const poll = async () => (await controller.handle({action: 'poll', owner})).jobs;
  async function open({url, session, mode}, answers) {
    assert.equal(markedSession(url), session);
    const page = await context.newPage();
    tabs.set(session, {page, cdp: await context.newCDPSession(page)});
    at(owner + ' loading ' + session);
    await page.goto(url, {timeout: capOf(TEST_MS)});
    for (const content of scripts) await page.addScriptTag({content});
    await page.evaluate(plan => window.__jobPilottoFillKnownFields(plan), answers);
    const inspect = () => page.evaluate(`(${submissionPage})('inspect', {control:'Record fixture', mode:'${mode}'})`);
    const seen = await inspect();
    const proof = await controller.judgment({background: {owner, session}, sketch: {url, ...seen.snapshot}},
      {answer: 'ready', step: 'final', submitControl: 'Record fixture', confidence: 1, botCheck: false});
    const decision = await controller.handle({action: 'ready', owner, session, ...proof, ...seen, pageCurrent: (await inspect()).seal === seen.seal});
    return {decision, page, seen};
  }
  async function close() {
    await controller.keepForms();
    fs.writeFileSync(file, JSON.stringify({sections, events, records}));
    await browser.close();
  }
  return {controller, store, kept, events, poll, open, close, visible: () => visible};
}

test('Full automation: ten jobs, five receipts, reopen each of five missing answers tomorrow and finish exactly once', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overnight-apply-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const evening = Date.parse('2026-12-18T21:00:00Z'), morning = evening + 12 * 3600000;
  const first = await boot(t, dir, evening, 'evening');
  const queued = await first.controller.enqueue(jobs, 'auto');
  assert.equal(queued.sessions.length, 10, JSON.stringify(queued));
  const starts = await first.poll();
  assert.equal(starts.length, 10);
  assert.deepEqual(starts.map(start => start.session).sort(), [...queued.sessions].sort());
  assert.deepEqual(starts.map(start => start.url.split('#')[0]).sort(), jobs.map(job => job.url).sort());
  const waiting = new Map();
  for (const start of starts) {
    const {session, mode} = start;
    assert.equal(mode, 'auto');
    const job = jobs.find(row => row.url === start.url.split('#')[0]);
    const index = jobs.indexOf(job);
    assert.ok(index >= 0);
    const missing = index % 2 === 1 ? index % fields.length : -1;
    const plan = fields.map(({field}, i) => ({field, value: values(job.id)[i]}));
    const {decision, page, seen} = await first.open(start, plan.filter((_, i) => i !== missing));
    if (missing >= 0) {
      assert.equal(decision.reason, 'incomplete_or_uncertain', JSON.stringify(decision));
      assert.ok(!decision.submit);
      assert.deepEqual(await page.evaluate(() => window.receipts), []);
      waiting.set(session, {job, missing});
      continue;
    }
    assert.equal(decision.submit, true, JSON.stringify(decision));
    const permit = await page.evaluate(`(${submissionPage})('press', ${JSON.stringify({control: decision.control, seal: seen.seal, mode})})`);
    assert.ok(permit.ready);
    const press = await page.evaluate(`(${automaticPress})(${JSON.stringify(permit.token)})`);
    assert.ok(press.pressed);
    assert.deepEqual(await page.evaluate(() => window.receipts), [values(job.id)]);
    assert.ok((await first.controller.outcome({session, owner: 'evening', attempt: decision.attempt}, true)).ok);
  }
  assert.equal(waiting.size, 5);
  assert.equal(first.events.length, 5);
  await first.close();

  const next = await boot(t, dir, morning, 'morning');
  await next.controller.sweepInterrupted();
  at('restoring only the five incomplete sessions');
  const reopened = [];
  // Two at a time since 21 Dec 2026 (lib/background-apply-controller.js REOPENED_AT_ONCE): a form that has done its fill lets the next one in.
  for (const opensNow of [2, 2, 1]) {
    const starts = await next.poll();
    assert.equal(starts.length, opensNow, 'at most two reopened forms fill side by side');
    for (const start of starts) {
      assert.equal(start.restored, true);
      // Owner, 19 Dec 2026: "Yes, always continue (Recommended)": in its own mode with its own confirmation. The evening's stamp goes on; a restart never makes a new one.
      assert.equal(start.mode, 'auto', 'it continues in its own mode');
      assert.equal((await next.store.read(waiting.get(start.session).job.url)).autoConfirmedAt, new Date(evening).toISOString(), 'a restart must not renew permission to send');
      const restored = next.kept.answersFor(start.url, fields);
      assert.deepEqual(restored?.rest, [fields[waiting.get(start.session).missing]]);
      const {decision} = await next.open(start, restored.answers);
      assert.equal(decision.reason, 'incomplete_or_uncertain');
      assert.ok(!decision.submit);
      reopened.push(start);
    }
  }
  assert.deepEqual(reopened.map(job => job.session).sort(), [...waiting.keys()].sort());
  // Inspect before Playwright can scroll or fill the field. The session reveal alone must expose the right page.
  for (const i of [3, 0, 4, 1, 2]) {
    const {session} = reopened[i], {job, missing} = waiting.get(session);
    at('revealing ' + job.id);
    assert.ok((await next.controller.reveal(session)).ok);
    const page = next.visible(), selector = '#' + fields[missing].field;
    assert.equal(markedSession(page.url()), session);
    assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll('input,textarea'), el => el.value)),
      values(job.id).map((value, index) => index === missing ? '' : value));
    assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll(':invalid:not(form)'), el => el.id)), [fields[missing].field]);
    const field = page.locator(selector);
    assert.ok(await field.isVisible() && await field.isEditable({timeout: capOf(TEST_MS)}));
    assert.ok(await field.evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el;
    }), 'the missing field must already be in view and unobstructed');
    assert.deepEqual(await page.evaluate(() => window.receipts), []);
    await page.fill(selector, values(job.id)[missing], {timeout: capOf(TEST_MS)});
    await page.getByRole('button', {name: 'Record fixture'}).click({timeout: capOf(TEST_MS)});
    assert.deepEqual(await page.evaluate(() => window.receipts), [values(job.id)]);
    assert.ok((await next.controller.outcome({session, owner: 'morning', humanAt: morning}, true)).ok);
    assert.equal(next.kept.read(session), null);
  }
  assert.equal(next.events.length, 5, 'no further automatic reservations');
  for (const job of jobs) assert.equal((await next.store.read(job.url)).state, 'receipt_confirmed');
  assert.deepEqual(await next.poll(), []);
}));
