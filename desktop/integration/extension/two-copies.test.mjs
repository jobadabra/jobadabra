/* global chrome */
// Two Jobadabra extensions in one Chrome (a folder copy beside a store or beta one): only one works on a page (real extensions, fixture page, fake data). Guard for: extension/one-copy.js.
// Owner, 12 Dec 2026 (the beta listing plan): "start with PR 1 (stand-down + beta zip)"; a person who installs the beta extension still has the normal one until they remove it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {EXTENSION_WORKER} from '../../e2e/lib/own-worker.mjs';

const FORM = '<!doctype html><title>ML Engineer</title><body><h1>Apply: ML Engineer</h1><form><label>First name <input id="first_name" name="first_name"></label><label>Email <input id="email" name="email"></label><button>Submit application</button></form>';
const until = async (what, check) => { for (let i = 0; i < 100; i++) { const found = await check(); if (found) return found; await new Promise(resolve => setTimeout(resolve, 200)); } throw new Error(`never: ${what}`); };

test('two copies in one browser: one takes the page the app opened, the other leaves it alone', async () => {
  let ids = [];
  const app = await startRealExtension({allowAllSites: true, secondCopy: true, answer: {'/extension/tabs': () => ({ok: true, copies: ids})}});
  try {
    const idOf = worker => worker.url().split('/')[2];
    const workers = await until('both copies run', () => { const found = app.context.serviceWorkers().filter(worker => EXTENSION_WORKER.test(worker.url())); return found.length === 2 && found; });
    const named = await Promise.all(workers.map(async worker => ({worker, id: idOf(worker), beta: await worker.evaluate(() => /BETA/.test(chrome.runtime.getManifest().name))})));
    // The app's order is what counts, not which copy came first: the second copy (no built-in place, like the beta item) is named first.
    const [works, rests] = [named.find(copy => copy.beta), named.find(copy => !copy.beta)];
    ids = [works.id, rests.id];
    for (const {worker} of named) await worker.evaluate(() => chrome.alarms.create('report-tabs', {when: Date.now() + 100, periodInMinutes: 0.5}));   // the 30 s check-in, now
    await until('both copies heard the app\'s order', async () => (await Promise.all(named.map(({worker}) => worker.evaluate(() => chrome.storage.local.get('copies'))))).every(({copies}) => copies?.[0] === works.id));
    await app.context.route('https://jobs.example.test/**', route => route.fulfill({status: 200, contentType: 'text/html', body: FORM}));
    await app.page.goto('https://jobs.example.test/post/apply#jobpilotto-fill');
    const armed = async ({worker}) => Object.entries(await worker.evaluate(() => chrome.storage.session.get(null))).filter(([key, value]) => key.startsWith('armed:') && value).length;
    await until('a copy took the page', async () => await armed(works) || await armed(rests));
    await app.page.waitForTimeout(2500);   // the other copy has had its chance: the page loaded long ago
    assert.equal(await armed(works), 1, 'the copy the app names first works on the page');
    assert.equal(await armed(rests), 0, 'the other copy never takes it');
  } finally { await app.close(); }
});
