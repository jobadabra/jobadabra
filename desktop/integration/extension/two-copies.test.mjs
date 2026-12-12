/* global chrome */
// Two Jobadabra extensions in one Chrome (a folder copy beside a store or beta one): only one works on a page (real extensions, fixture page, fake data). Guard for: extension/one-copy.js.
// Owner, 12 Dec 2026 (the beta listing plan): "start with PR 1 (stand-down + beta zip)"; a person who installs the beta extension still has the normal one until they remove it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {EXTENSION_WORKER} from '../../e2e/lib/own-worker.mjs';
import {at, capOf, CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';

const TEST_MS = 90000, TEST_CAP = {timeout: TEST_MS + CLOSE_MS + 5000};
const FORM = '<!doctype html><title>ML Engineer</title><body><h1>Apply: ML Engineer</h1><form><label>First name <input id="first_name" name="first_name"></label><label>Email <input id="email" name="email"></label><button>Submit application</button></form>';
// Waits for `done(value)` of what `read` sees, and fails with what it saw last.
const until = async (what, read, done) => {
  at(what);
  const {value} = await pollUntil(read, done, {capMs: capOf(30000), log: () => {}});
  assert.ok(done(value), `${what}: last seen ${JSON.stringify(value)}`);
  return value;
};

test('two copies in one browser: one takes the page the app opened, the other leaves it alone', TEST_CAP, clocked(TEST_MS, async () => {
  at('starting the browser with two copies');
  let named = [];   // the app's order; empty: an app that names none
  const app = await startRealExtension({allowAllSites: true, secondCopy: true, onCleanup: onHang, answer: {'/extension/tabs': () => ({ok: true, copies: named})}});
  try {
    const running = () => app.context.serviceWorkers().filter(worker => EXTENSION_WORKER.test(worker.url()));
    await until('both copies run', async () => running().length, count => count === 2);
    const all = await Promise.all(running().map(async worker => ({worker, id: worker.url().split('/')[2], beta: await worker.evaluate(() => /BETA/.test(chrome.runtime.getManifest().name))})));
    const folder = all.find(copy => !copy.beta), beta = all.find(copy => copy.beta);
    await app.context.route('https://jobs.example.test/**', route => route.fulfill({status: 200, contentType: 'text/html', body: FORM}));

    // The copy that rests says so for the page's last load event: from then on nothing else could make it take the page.
    const onlyOneTakes = async (works, rests, path) => {
      const page = await app.context.newPage();
      const state = ({worker}) => worker.evaluate(async marked => {
        const [tab] = (await chrome.tabs.query({})).filter(({url}) => url?.includes(marked)), session = await chrome.storage.session.get(null), {'jp-decisions': log = []} = await chrome.storage.local.get('jp-decisions');
        return {armed: !!session[`armed:${tab?.id}`], left: log.some(({text, fields}) => text === 'left to the other Jobadabra extension' && fields?.tab === tab?.id && fields?.at === 'complete')};
      }, path);
      await page.goto(`https://jobs.example.test/${path}#jobpilotto-fill`);
      await until(`${path}: one copy takes the page and the other leaves it`, async () => ({works: await state(works), rests: await state(rests)}), seen => seen.works?.armed && seen.rests?.left);
      assert.equal((await state(rests)).armed, false, 'the copy that left the page never took it');
      await page.close();
    };

    await onlyOneTakes(folder, beta, 'before-the-app-names-the-beta-copy');

    named = [beta.id, folder.id];
    for (const {worker} of all) await worker.evaluate(() => chrome.alarms.create('report-tabs', {delayInMinutes: 0.01, periodInMinutes: 0.5}));   // the 30 s check-in, now
    await until('both copies heard the app\'s order', () => Promise.all(all.map(({worker}) => worker.evaluate(async () => (await chrome.storage.local.get('copies')).copies || []))), heard => heard.length === 2 && heard.every(ids => ids[0] === beta.id));
    await onlyOneTakes(beta, folder, 'after-the-app-puts-the-beta-copy-first');
  } finally { at('closing the browser'); await app.close(); }
}));
