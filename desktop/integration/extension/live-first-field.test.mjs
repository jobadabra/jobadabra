/* global window, document */
// Guard: data — the live view's first opening (desktop/ready-fill/live.mjs FIRST_FIELD) starts at the application's first field, never at a site search above it.
// Why (21 Dec 2026, Codex on the live-place PR): a page with a search box before its application form scrolled to the box and the session was then marked as opened. Real headless Chrome; no network, no AI.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {FIRST_FIELD} from '../../ready-fill/live.mjs';

const PAGE = `<!doctype html><html lang="en"><body><form id="find"><input type="search" id="q"></form><div role="search"><input id="s2"></div><form id="app"><div style="height:1800px"></div>
<label for="first">First name</label><input id="first"><input id="last"><textarea id="why"></textarea><button type="submit">Send</button></form><div style="height:3000px"></div></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('the first opening scrolls to the application form\'s first field, not to a search box above it', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    assert.equal(await page.evaluate(FIRST_FIELD), true);
    const top = await page.evaluate(() => document.getElementById('first').getBoundingClientRect().top);
    assert.ok(Math.abs(top) < 4, `the application's first field is at the top of the view: ${top}`);
  } finally { await page.close(); }
});

test('a page with no field stays where it is', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<!doctype html><body><div style="height:4000px"></div></body>');
    await page.evaluate(() => window.scrollTo(0, 500));
    assert.equal(await page.evaluate(FIRST_FIELD), false);
    assert.equal(await page.evaluate(() => window.scrollY), 500);
  } finally { await page.close(); }
});

// Why (A134, 22 Dec 2026, live): "Open in form" for a box low in the form revealed the live view at the form's top: the page was scrolled to the box, then the first opening scrolled it back to the first field.
test('a page already scrolled to a field (the one "Open in form" was asked for) stays there on the first opening', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    await page.evaluate(() => { document.getElementById('why').scrollIntoView({block: 'center', behavior: 'instant'}); document.documentElement.setAttribute('data-jobadabra-pointed', ''); });
    const before = await page.evaluate(() => window.scrollY);
    assert.ok(before > 0);
    await page.evaluate(FIRST_FIELD);
    assert.equal(await page.evaluate(() => window.scrollY), before, 'the place is kept');
  } finally { await page.close(); }
});

// A80: the fill leaves the page scrolled at its last field; nobody pointed there, so the first opening still starts at the first field.
test('a page the fill left scrolled at its end still starts at the first field', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    await page.evaluate(() => document.getElementById('why').scrollIntoView({block: 'end', behavior: 'instant'}));
    await page.evaluate(FIRST_FIELD);
    const top = await page.evaluate(() => document.getElementById('first').getBoundingClientRect().top);
    assert.ok(Math.abs(top) < 4, `at the first field: ${top}`);
  } finally { await page.close(); }
});
