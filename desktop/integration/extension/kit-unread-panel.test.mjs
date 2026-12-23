// Integration test (extension layer): a job whose prepared answers cannot be read is not filled as if it had none, and the first, automatic fill says so on the panel.
// Why (23 Dec 2026, Sentry APP-73, coordinator 27): a silent Notion read counted as "no kit" and nobody was told. Real: the extension in a headless Chromium; stood in: the app (its kit read answers 502).
/* global document, location */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';

const FORM = `<!doctype html><title>Platform Engineer</title><body><form><h1>Platform Engineer</h1>
<label>First name <input name="f" required></label><label>Email <input name="e" type="email" required></label><label>Phone <input name="p" required></label><button>Submit application</button></form>`;
// Three required fields: the panel stays off a page with fewer (review.js MIN_FIELDS). The note goes on the panel, or in a box on the page when the panel is not there yet: the person reads it either way.
const WORDS = 'Your prepared answers for this job could not be read, so nothing was filled. Press Fill again.';

test('an unreadable kit: nothing is typed, and the automatic fill says why', {timeout: 120000}, async () => {
  const app = await startRealExtension({extensionDir: process.env.REAL_EXTENSION_DIR || undefined, allowAllSites: true, answer: {
    '/extension/page-kind': () => ({role: 'form', kind: 'form', botCheck: false, by: 'ai'}),
    '/extension/kit': () => ({httpStatus: 502, error: 'NoAnswer: Notion did not answer'})}});
  try {
    await app.context.route('https://jobs.example.test/**', route => route.fulfill({status: 200, contentType: 'text/html', body: FORM}));
    await app.page.goto('https://jobs.example.test/apply');
    await app.page.bringToFront();   // the person is looking at this tab: its panel is drawn there
    await app.page.evaluate(() => { location.hash = 'jobpilotto-fill'; });
    await app.page.waitForFunction(words => (document.getElementById('jobadabra-review-host')?.shadowRoot?.textContent + document.documentElement.textContent).includes(words), WORDS, {timeout: 60000, polling: 250});
    assert.deepEqual(await app.page.evaluate(() => [...document.querySelectorAll('input')].map(input => input.value)), ['', '', '']);
  } finally { await app.close(); }
});
