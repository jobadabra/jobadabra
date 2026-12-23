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

async function use(label, value, before = () => {}) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: FORM}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    await page.evaluate(before);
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

// A216 (22 Dec 2026): a Use on a form handed over at a bot check said only "fill-error". The page was stopped, which refuses every fill; the log now says so, and names a thrown error by its type, never its words.
test('a Use the page fill refused names the kind of refusal, without the page\'s or the answer\'s words', async () => {
  const stopped = await use('Full name', 'Ada Example', () => { window.__jobadabraStopped = true; });
  assert.deepEqual([stopped.ok, stopped.why, stopped.kind], [false, 'fill-error', 'stopped']);
  const threw = await use('Full name', 'Ada Example', () => { window.__jobPilottoFillKnownFields = () => { throw new TypeError('Ada Example is not a function'); }; });
  assert.deepEqual([threw.ok, threw.why, threw.kind], [false, 'fill-error', 'TypeError']);
  assert.doesNotMatch(JSON.stringify([stopped, threw]), /Ada/);
});

// A menu drawn as a button whose options are listed as soon as it opens: the menu operator (page/controls.js) fills it itself, so nothing is left to click (Claude review on #5203).
const MENU = `<!doctype html><title>Apply</title><form onsubmit="return false"><label for="city">Location</label><button type="button" id="city" role="combobox" aria-haspopup="listbox" aria-expanded="false"><span>Select your city</span></button></form>
<script>const button = document.getElementById('city'); button.addEventListener('click', () => { const open = document.querySelector('ul'); if (open) { open.remove(); button.setAttribute('aria-expanded', 'false'); return; }
const list = document.createElement('ul'); list.setAttribute('role', 'listbox'); button.setAttribute('aria-expanded', 'true');
for (const name of ['Zurich', 'Belgrade']) { const item = document.createElement('li'); item.setAttribute('role', 'option'); item.textContent = name; item.addEventListener('click', () => { button.firstElementChild.textContent = name; list.remove(); button.setAttribute('aria-expanded', 'false'); }); list.append(item); }
document.body.append(list); });</script>`;

test('a menu the menu operator fills itself is left with nothing to click: no badge, not armed', async () => {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: MENU}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    const used = await page.evaluate(() => window.__jobadabraFillOne('Location', 'Zurich'));
    assert.deepEqual([used.ok, await page.locator('#city').innerText(), await page.locator('[data-jobadabra-armed], .jobadabra-badge').count()], [true, 'Zurich', 0], JSON.stringify(used));
  } finally { await page.close(); }
});
