/* global document, sessionStorage */
// Guard: privacy — "Open in my browser" for jobs on one form address, told apart only after "#": the real extension in a real headless Chromium, the real extension server, made-up jobs and letters.
// Why (#4905, 19 + 20 Dec 2026): the second job's tab was given the first one's page and letter. The layer below (the server alone): integration/app/answers-one-job.test.js, which also holds the cookies
// (the extension sets them only with the person's optional "cookies" permission, which a fresh test browser does not have).
// Job: serve stored answers
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {extensionWorker} from '../../e2e/lib/own-worker.mjs';
import {FIXTURE_CV, startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {CLOSE_MS, at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {setExtensionStorage} from '../../ready-fill/extension-storage.mjs';
import {startSessionKit} from '../app/session-kit.js';

const TEST_MS = 90000;   // a hang guard: the browser starts in ~2 s and a tab is filled in a few
const BOARD = 'https://jobs.example.test/board', FORM = 'https://jobs.example.test/apply';
const NURSE = `${BOARD}#job:acme--nurse--madrid`, COOK = `${BOARD}#job:acme--cook--madrid`, DRIVER = `${BOARD}#job:acme--driver--madrid`;
const HTML = {
  '/board': '<!doctype html><title>Jobs at Acme</title><h1>Jobs at Acme</h1><p>Nurse, Madrid</p><p>Cook, Madrid</p><p>Driver, Madrid</p>',
  '/apply': '<!doctype html><title>Apply</title><h1>Apply</h1><form><label for="first">First name</label><input id="first" required><label for="cv">CV</label><input id="cv" type="file" accept=".pdf"><label for="letter">Cover letter</label><textarea id="letter" required></textarea><button type="button">Send</button></form>',
};
/** What the hidden browser held for one job: its letter, and a value in the tab's own storage. */
const held = letter => ({url: FORM, storage: {cookies: [], origins: []}, sessionStorage: {draft: letter},
  snapshot: {fields: [{id: 'first', type: 'text', label: 'First name', value: 'Ada'}, {id: 'letter', type: 'textarea', label: 'Cover letter', value: letter}], files: []},
  night: {role: 'form', answers: [['first', 'First name', 'Ada'], ['letter', 'Cover letter', letter]].map(([field, label, value]) => ({field, label, answer: {field, value, use: 'fill', confidence: 'high', fact: 'none'}}))}});

test('jobs on one form address: each tab gets its own page and letter, and a job with nothing kept gets nothing of the other', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  at('starting the app server');
  const kit = await startSessionKit();
  let app;
  t.after(async () => { await app?.close(); await kit.close(); });   // the browser first: the server's close waits for its open connections
  // Each of the two has its own tailored CV, told apart by its size: the extension asks for it by the page's address, which names neither job.
  const cv = await import('../../lib/cv.js'), general = fs.readFileSync(FIXTURE_CV), sizes = {};
  fs.writeFileSync(kit.storage.path('cv.pdf'), general);
  fs.mkdirSync(path.dirname(cv.pdfPath(kit.storage, 'J1')), {recursive: true});
  for (const [code, url, extra] of [['J1', NURSE, 10], ['J2', COOK, 20]]) {
    const file = cv.pdfPath(kit.storage, code), data = Buffer.concat([general, Buffer.from(`\n${'%'.repeat(extra)}`)]);
    fs.writeFileSync(file, data); fs.writeFileSync(file.replace(/pdf$/, 'json'), JSON.stringify({job: {code, url, company: 'Acme'}}));
    sizes[url] = data.length;
  }
  const handoffs = await import('../../lib/ready-handoff.js'), {handoffRoute} = await import('../../lib/ready-handlers.js');
  const asked = [];   // [the tab's address, the page it was sent to or null]
  kit.server.setVisitRoute('/extension/ready-handoff', async payload => { const answer = await handoffRoute(payload); asked.push([payload.url, answer.handoff?.url || null]); return answer; });
  at('starting the extension');
  app = await startRealExtension({extensionDir: process.env.REAL_EXTENSION_DIR || undefined, appPort: kit.server.PORT, allowAllSites: true, offline: true});
  onHang(app.close);
  await setExtensionStorage(await extensionWorker(app.context), {workerUrl: `http://127.0.0.1:${kit.server.PORT}`, token: kit.server.extensionToken(kit.storage)});
  await app.context.route('https://jobs.example.test/**', route => route.fulfill({contentType: 'text/html', body: HTML[new URL(route.request().url()).pathname] || ''}));
  /** The app's Apply press, then the tab it opens in the person's browser. */
  const open = async (url, id) => {
    const {session} = await kit.applyOne(url, {company: 'Acme'}, id), page = await app.context.newPage();
    await page.goto(kit.browser.opened.at(-1), {timeout: capOf(15000)}).catch(error => { if (!/ERR_ABORTED|interrupted/.test(error.message)) throw error; });   // sent on to its own page while it loads
    return {page, session: session.id};
  };
  const letterOf = page => page.evaluate(() => [document.querySelector('#letter')?.value ?? null, sessionStorage.getItem('draft')]);
  const cvOf = page => page.waitForFunction(() => document.querySelector('#cv')?.files[0]?.size, null, {timeout: capOf(40000)}).then(size => size.jsonValue());
  const filled = (page, letter) => page.waitForFunction(want => document.querySelector('#letter')?.value === want, letter, {timeout: capOf(40000)});

  handoffs.keepForJob(held('Letter for the nurse'), NURSE);
  handoffs.keepForJob(held('Letter for the cook'), COOK);
  at('opening the three jobs: the driver has nothing kept');
  const driver = await open(DRIVER, 'driver1'), nurse = await open(NURSE, 'nurse1'), cook = await open(COOK, 'cook1');
  assert.deepEqual([driver.session, nurse.session, cook.session], ['driver1', 'nurse1', 'cook1'], 'three jobs, three sessions');
  at('waiting for the nurse and the cook to be filled');
  await filled(nurse.page, 'Letter for the nurse');
  await filled(cook.page, 'Letter for the cook');
  assert.deepEqual([await letterOf(nurse.page), await letterOf(cook.page)], [['Letter for the nurse', 'Letter for the nurse'], ['Letter for the cook', 'Letter for the cook']], 'its own letter and its own tab storage');
  assert.deepEqual([await cvOf(nurse.page), await cvOf(cook.page)], [sizes[NURSE], sizes[COOK]], 'its own tailored CV');
  assert.deepEqual([nurse.page, cook.page, driver.page].map(page => new URL(page.url()).pathname), ['/apply', '/apply', '/board'], 'the kept two are sent to their form, the driver nowhere');
  assert.deepEqual(asked.filter(([url]) => url.endsWith('=driver1')).map(([, sent]) => sent), [null], 'the driver\'s tab asked, and got nothing');

  at('the driver reaches the same form by itself');
  await driver.page.goto(`${FORM}#jobpilotto-fill=driver1`, {timeout: capOf(15000)});
  await driver.page.waitForFunction(() => /"state":"(done|error|no-form|account)"/.test(document.documentElement.dataset.jobpilottoFill || ''), null, {timeout: capOf(40000)});   // its fill has ended
  assert.deepEqual(await letterOf(driver.page), ['', null], 'an empty field, never another job\'s letter');
  assert.equal(await cvOf(driver.page), general.length, 'the general CV');
}));
