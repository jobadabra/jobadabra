// A filled form survives its browser's end: a real Chromium (headless, never a window on a developer's screen) fills two steps of a fictional local form, each step is
// read into its kept form (live.mjs handoffOf, lib/kept-forms.js), the browser ends and a fresh one starts on the same profile. The session cookie comes back
// (lib/kept-forms-keeper.js reseed), the form reopens at its first step, and every question of both steps is answered from the kept answers with none left for the AI.
/* global document */
// Stood in: the fill (the extension's) and the page. Nothing here reaches the owner's app, profile or a real site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {handoffOf} from '../../ready-fill/live.mjs';
import {createKeptForms} from '../../lib/kept-forms.js';
import {createFormKeeper} from '../../lib/kept-forms-keeper.js';

const TEST_MS = 60000;   // a hang guard: each browser starts in ~1 s, the pages are local
const STEPS = {
  '/apply/1': '<label for="first">First name</label><input id="first"><label for="mail">Email</label><input id="mail" type="email">',
  '/apply/2': '<label for="why">Why us?</label><textarea id="why"></textarea><label for="country">Country</label><select id="country"><option value="">Choose</option><option value="CH">Switzerland</option></select>',
};
const QUESTIONS = {'/apply/1': [{field: 'first', label: 'First name'}, {field: 'mail', label: 'Email'}], '/apply/2': [{field: 'why', label: 'Why us?'}, {field: 'country', label: 'Country'}]};

test('a filled two-step form comes back after its browser ended: its session cookie, its first step, and every answer with no AI', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url === '/apply/1') res.setHeader('set-cookie', 'sid=abc; Path=/');   // a session cookie: it dies with the browser
    res.end(`<!doctype html><title>Apply</title><form>${STEPS[req.url] || ''}</form>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`, job = `${base}/jobs/1`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-kept-forms-')), profile = path.join(dir, 'profile');
  const lock = {seal: text => Buffer.from(text).toString('base64'), unseal: sealed => Buffer.from(sealed, 'base64').toString()};   // stands in for the Keychain-held key
  const kept = createKeptForms(path.join(dir, 'kept-forms'), lock);
  const open = async () => { const context = await chromium.launchPersistentContext(profile, {headless: true}); onHang(() => context.close()); const page = context.pages()[0] || await context.newPage(); return {context, page, cdp: await context.newCDPSession(page)}; };
  at('filling two steps');
  const first = await open();
  await first.page.goto(`${base}/apply/1`);
  await first.page.fill('#first', 'Ada'); await first.page.fill('#mail', 'ada@example.test');
  kept.save('s1', job, await handoffOf(first.cdp));
  await first.page.goto(`${base}/apply/2`);
  await first.page.fill('#why', 'Your products'); await first.page.selectOption('#country', 'CH');
  kept.save('s1', job, await handoffOf(first.cdp));
  await first.context.close();
  at('reopening in a fresh browser');
  const second = await open();
  await second.page.goto(`${base}/jobs/1`);
  assert.equal(await second.page.evaluate(() => document.cookie), '', 'positive control: the session cookie died with the browser');
  await createFormKeeper({kept, page: async () => null, send: (method, params) => second.cdp.send(method, params)}).reseed('s1');
  const start = kept.read('s1').start;
  assert.equal(start, `${base}/apply/1`, 'the form reopens at its first step');
  await second.page.goto(start);
  assert.equal(await second.page.evaluate(() => document.cookie), 'sid=abc', 'its cookie is back before the page loads');
  for (const [step, asked] of Object.entries(QUESTIONS)) {
    const answered = kept.answersFor(`${base}${step}#jobpilotto-fill=s1`, asked, job);
    assert.deepEqual(answered.rest, [], `${step}: nothing left for the AI`);
    assert.deepEqual(answered.answers.map(each => [each.field, each.value]), asked.map(({field}) => [field, {first: 'Ada', mail: 'ada@example.test', why: 'Your products', country: 'Switzerland'}[field]]), step);
  }
  await second.context.close();
  server.close();
}));
