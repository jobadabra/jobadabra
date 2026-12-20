// Integration test (extension layer): a posting that shows its own application form in a frame is filled in that frame; the page's Apply link is pressed only when the frame shows no form.
// Why (20 Dec 2026, A26, the owner's log of 18 Dec): the AI named the form's frame on the posting, "Apply Now" was pressed first, and it led to the employer's job list: 16 presses of 16, twice
// "no form". Nothing played a posting that has BOTH a form frame and an Apply link that leaves it.
// Real: the extension as the app copies it for its hidden browser, in headless Chromium. Stood in: the app (a loopback server) and the two sites (answered inside the browser, nothing leaves it).
/* global globalThis */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {OWNED_WORKER} from '../../e2e/lib/own-worker.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {copyForNight} from '../../ready-fill/extension-copy.mjs';
import {setExtensionStorage} from '../../ready-fill/extension-storage.mjs';
import {POST_CORS} from '../../lib/server-http.js';
import {sessionTabUrl} from '../../lib/session-tab.js';

const READ_MS = 45000;   // hang guard only
const SITE = 'https://careers.employer.test', BOARD = 'https://forms.board.test';
const FORM = '<form><label for="n">Name *</label><input id="n" required><label for="m">E-mail *</label><input id="m" type="email" required><button type="submit">Send</button></form>';
const posting = (frame, apply) => `<h1>Engineer</h1><p>We look for an engineer.</p><a href="${apply}">Apply Now</a><iframe src="${BOARD}${frame}" style="width:700px;height:900px;border:0"></iframe>`;
const PAGES = {
  [`${SITE}/jobs/framed`]: posting('/embed/form', '/'),             // the shape of 18 Dec: the form is here, Apply leads to the job list
  [`${SITE}/jobs/no-form-in-frame`]: posting('/embed/video', '/apply'),   // the frame named holds no form: Apply is the way, as before
  [`${SITE}/jobs/late-frame`]: posting('/embed/late', '/'),         // nothing in the frame yet, and Apply leads to the job list
  [`${SITE}/`]: '<h1>Open jobs</h1><a href="/jobs/other">Another job</a>',
  [`${SITE}/apply`]: FORM,
  [`${BOARD}/embed/form`]: FORM,
  [`${BOARD}/embed/late`]: () => (visited.filter(page => page === `${BOARD}/embed/late`).length > 1 ? FORM : '<p>Loading</p>'),   // empty the first time, the form the second
  [`${BOARD}/embed/video`]: '<p>A film about our office</p>',
};
const bare = url => String(url).split('#')[0].split('?')[0];

/** The page-kind AI's answer for one page, from what the page is: the posting names its frame by index, as the AI did on 18 Dec. */
function kindOf(url) {
  const page = bare(url);
  if (page === `${SITE}/`) return {role: 'no-form', kind: 'other', applyButton: '', botCheck: false, by: 'ai'};
  if (page.includes('/jobs/')) return {role: 'no-form', kind: 'posting', applyButton: 'Apply Now', applyBy: 'form', form_frame: 0, botCheck: false, by: 'ai'};
  return {role: 'form', kind: 'form', botCheck: false, by: 'ai'};
}

let app, context, worker, dir, pending = [];
const visited = [], waiters = new Map();

/** The stand-in app: hands each read over once on a poll and keeps its report. */
function startApp() {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const route = new URL(req.url, 'http://x').pathname, sent = body ? JSON.parse(body) : {};
      const json = value => { res.writeHead(200, {'content-type': 'application/json', ...POST_CORS}); res.end(JSON.stringify(value)); };
      if (req.method === 'OPTIONS') { res.writeHead(204, POST_CORS); res.end(); return; }
      if (route === '/extension/background-apply' && sent.action === 'poll') { const jobs = pending; pending = []; json({ok: true, jobs, closes: []}); return; }
      if (route === '/extension/background-apply' && sent.action === 'triage-read') waiters.get(sent.session)?.(sent);
      json(route === '/extension/page-kind' ? kindOf(sent.url) : {ok: true});
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({port: server.address().port, close: () => new Promise(done => { server.close(done); server.closeAllConnections?.(); })})));
}

before(async () => {
  app = await startApp();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-form-frame-'));
  const extension = path.join(dir, 'extension');
  copyForNight(app.port, EXTENSION_DIR, extension, {owned: true});
  context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {headless: false, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--headless=new', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--no-first-run', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]});
  await context.route(/^https:/, route => {
    const url = bare(route.request().url());
    if (route.request().resourceType() === 'document') visited.push(url);
    const page = typeof PAGES[url] === 'function' ? PAGES[url]() : PAGES[url];
    return page ? route.fulfill({contentType: 'text/html', body: `<!doctype html><title>x</title><body>${page}</body>`}) : route.fulfill({status: 404, body: ''});
  });
  worker = context.serviceWorkers().find(each => OWNED_WORKER.test(each.url())) || await context.waitForEvent('serviceworker', {predicate: each => OWNED_WORKER.test(each.url()), timeout: 30000});
  await setExtensionStorage(worker, {workerUrl: `http://127.0.0.1:${app.port}`, token: 'stand-in-token', backgroundOwner: 'stand-in-owner'});
});

after(async () => {
  await context?.close();
  await app?.close();
  if (dir) fs.rmSync(dir, {recursive: true, force: true});
});

/** One read of a posting, to its report. -> {report, pages}: the report and every page the browser opened for it. */
async function read(url, session) {
  onHang(() => context?.close()); onHang(() => app?.close());
  visited.length = 0;
  let cap;
  const reported = new Promise(resolve => { waiters.set(session, resolve); cap = setTimeout(() => resolve(null), capOf(READ_MS)); });
  pending.push({session, url: sessionTabUrl(url, session), mode: 'read'});
  at('the poll that hands the read over');
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  at('the read\'s report');
  const report = await reported;
  clearTimeout(cap);
  return {report, pages: [...visited]};
}

test('a posting with its form in a frame: the form is reached and the Apply link to the job list is never pressed', {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
  const {report, pages} = await read(`${SITE}/jobs/framed`, 'tr0000000f');
  assert.equal(report?.look?.role, 'form', `${JSON.stringify(report)} after ${JSON.stringify(pages)}`);
  assert.ok(!pages.includes(`${SITE}/`), `the employer's job list was opened: ${JSON.stringify(pages)}`);
}));

test('a frame that shows no form is not opened: Apply is pressed as before', {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
  const {report, pages} = await read(`${SITE}/jobs/no-form-in-frame`, 'tr0000000v');
  assert.equal(report?.look?.role, 'form', `${JSON.stringify(report)} after ${JSON.stringify(pages)}`);
  assert.equal(pages.at(-1), `${SITE}/apply`);
}));

test('the frame was empty and Apply led to the job list: the posting\'s frame is tried once, nothing on the list is pressed', {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
  const {report, pages} = await read(`${SITE}/jobs/late-frame`, 'tr0000000l');
  assert.equal(report?.look?.role, 'form', `${JSON.stringify(report)} after ${JSON.stringify(pages)}`);
  assert.deepEqual(pages, [`${SITE}/jobs/late-frame`, `${BOARD}/embed/late`, `${SITE}/`, `${BOARD}/embed/late`]);
}));
