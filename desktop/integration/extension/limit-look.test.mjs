// Integration test (extension layer): the new look at a form whose job a captcha once limited (extension/limit-look.js), in the app's hidden browser: a corner badge is no check, a box to tick is one, and only a read that was asked to look does.
// Why (24 Dec 2026, owner's rule): a wrong "none" would let Full automation take a job whose form asks a check. Real: the extension as the app copies it for its hidden browser, its own page reader, a headless Chromium.
// Stood in: the app (the poll, the page kind, the form judge's answer) and made-up pages. No AI, no employer, no real check; nothing is filled or pressed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {OWNED_WORKER} from '../../e2e/lib/own-worker.mjs';
import {at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {copyForNight} from '../../ready-fill/extension-copy.mjs';
import {setExtensionStorage} from '../../ready-fill/extension-storage.mjs';
import {POST_CORS} from '../../lib/server-http.js';
import {sessionTabUrl} from '../../lib/session-tab.js';

const READ_MS = 45000;   // hang guard only
const SITE = 'https://careers.example.com/', FRAME = `${SITE}recaptcha/frame`;
const frame = (style, kind, width, height) => `<div style="${style}"><div><iframe src="${FRAME}?size=${kind}" width="${width}" height="${height}" style="border:0"></iframe></div><textarea name="g-recaptcha-response" style="display:none"></textarea></div>`;
const CHECKS = {plain: '', badge: frame('position:fixed;right:0;bottom:14px;width:256px;height:60px', 'invisible', 256, 60), box: frame('width:304px;height:78px', 'normal', 304, 78)};
const form = check => `<!doctype html><title>Apply: Engineer</title><h1>Apply</h1><form><label>First name <input name="first_name" required></label><label>Email <input type="email" name="email" required></label>${check === 'box' ? CHECKS.box : ''}
<button type="submit">Submit application</button></form>${check === 'badge' ? CHECKS.badge : ''}`;

let forms, app, context, worker, dir;
const queue = [], told = {look: false, judge: null}, asked = [];
let heard = () => {};

function startApp() {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const sent = body ? JSON.parse(body) : {}, route = new URL(req.url, 'http://x').pathname;
      const json = value => { res.writeHead(200, {'content-type': 'application/json', ...POST_CORS}); res.end(JSON.stringify(value)); };
      if (req.method === 'OPTIONS') { res.writeHead(204, POST_CORS); res.end(); return; }
      if (sent.action === 'poll') { json({ok: true, jobs: queue.splice(0), closes: []}); return; }
      if (sent.action === 'triage-step') { json({ok: true, ...(told.look ? {look: true} : {})}); return; }
      if (sent.action === 'triage-read') { json({ok: true}); heard(sent); return; }
      if (route === '/extension/page-kind') { json({role: 'form', kind: 'form', botCheck: false, by: 'ai'}); return; }
      if (route === '/extension/account-judge') { asked.push(sent); json(told.judge); return; }
      json({ok: true});
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({port: server.address().port, close: () => new Promise(done => { server.close(done); server.closeAllConnections?.(); })})));
}

before(async () => {
  forms = await startForms();
  app = await startApp();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-limit-look-'));
  const extension = path.join(dir, 'extension');
  copyForNight(app.port, EXTENSION_DIR, extension, {owned: true});
  context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {headless: false, ignoreHTTPSErrors: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--headless=new', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, `--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors', '--no-first-run', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]});
  await context.route(url => url.href.startsWith(SITE), one => { const url = one.request().url(); return one.fulfill({contentType: 'text/html', body: url.startsWith(FRAME) ? '<!doctype html><p>protected</p>' : form(new URL(url).pathname.slice(1))}); });
  worker = context.serviceWorkers().find(each => OWNED_WORKER.test(each.url())) || await context.waitForEvent('serviceworker', {predicate: each => OWNED_WORKER.test(each.url()), timeout: 30000});
  await setExtensionStorage(worker, {workerUrl: `http://127.0.0.1:${app.port}`, token: 'stand-in-token', backgroundOwner: 'stand-in-owner'});
});
after(async () => {
  await context?.close();
  await app?.close();
  await forms?.close();
  if (dir) fs.rmSync(dir, {recursive: true, force: true});
});

const clean = {answer: 'needs_person', botCheck: false, loginWall: false, accountCreation: false};
let count = 0;
const reads = (title, {check, look = true, judge = clean, says, asks}) => test(title, {timeout: READ_MS + 30000}, clocked(READ_MS, async () => {
  onHang(() => context.close());
  Object.assign(told, {look, judge});
  asked.length = 0;
  const session = `tr0000001${count++}`, report = new Promise(resolve => { heard = resolve; });
  queue.push({session, url: sessionTabUrl(`${SITE}${check}`, session), mode: 'read'});
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  at('the read\'s report');
  const found = await report;
  assert.deepEqual([found.look?.role, found.checkLook, asked.length], ['form', says, asks], JSON.stringify(found));
  assert.equal(asked[0]?.sketch.cornerBadge, check === 'badge' && asks ? true : undefined, 'the judge is told of a proven badge only');
}));

reads('a form with no check at all: none', {check: 'plain', says: 'none', asks: 1});
reads('only an invisible check\'s corner badge: none', {check: 'badge', says: 'none', asks: 1});
reads('a box to tick is a check, and the AI is not asked', {check: 'box', says: 'check', asks: 0});
reads('a check only the AI sees is one', {check: 'badge', judge: {...clean, botCheck: true}, says: 'check', asks: 1});
reads('no answer from the AI: unsure', {check: 'plain', judge: {error: 'no AI'}, says: 'unsure', asks: 1});
reads('a read that was not asked to look says nothing of it', {check: 'badge', look: false, says: undefined, asks: 0});
