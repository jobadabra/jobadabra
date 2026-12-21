// Guard: data — a Use the form did not take names why in the log (a fixed code, never the answer), so a stranger's miss can be told from the log alone (A164: "could not fill one field asked from the app" said nothing more).
// Real Chrome on a made-up page with the extension's page scripts; no network, nothing is sent.
/* global window */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

// A search box whose typed words count only once a suggestion is picked: it empties itself at once, as a page that keeps nothing it was not offered.
const FORM = `<!doctype html><title>Apply</title><form onsubmit="return false"><label for="loc">Location</label><input id="loc" autocomplete="off"><label for="name">Full name</label><input id="name"></form>
<script>document.getElementById('loc').addEventListener('input', event => { setTimeout(() => { event.target.value = ''; }, 0); });</script>`;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function use(label, value) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: FORM}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    return await page.evaluate(([l, v]) => window.__jobadabraFillOne(l, v), [label, value]);
  } finally { await page.close(); }
}

test('a Use for a question the page does not ask, and one the box would not keep, each name their cause', async () => {
  assert.equal((await use('Salary', '70000')).why, 'no-field');
  const kept = await use('Location', 'Zurich');
  assert.equal(kept.ok, false);
  assert.match(kept.why, /^(not-held|menu-armed)$/, 'the box that empties itself says it did not hold the answer');
  assert.equal((await use('Full name', 'Ada Example')).ok, true);
});
