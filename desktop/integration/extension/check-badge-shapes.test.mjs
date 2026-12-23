// Integration test (extension layer): which boxes around a check's answer field are a check to solve, in a real layout. Only an invisible check's corner badge, proven by all of its marks, is not one.
// Why (23 Dec 2026, A221 and the review of #5264): the badge was listed as a check; a rule that only saw "pinned and bare" would also have passed over a visible box or puzzle. Unreadable is a check.
// Real: the extension's own form reader and Send flag in a headless Chromium. Stood in: the page and the check's frame, on example hosts; nothing reaches a network and nothing is solved.
/* global window */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {siteCheckIn} from '../../../extension/background-submit.js';

const HOST = 'https://jobs.example.test/form', CHECK = 'https://check.example.org/';
const CORNER = 'position:fixed;bottom:14px;right:-186px;width:256px;height:60px', MIDDLE = 'position:fixed;top:80px;left:200px', OVER = 'position:fixed;inset:0;background:#fff';
const frame = (kind, width, height) => `<iframe src="${CHECK}anchor${kind}" width="${width}" height="${height}" frameborder="0"></iframe>`;
const box = (style, inner, extra = '') => `<div style="${style}"><div>${inner}</div>${extra}<textarea name="g-recaptcha-response" style="display:none"></textarea></div>`;
const INVISIBLE = '?size=invisible&k=fictional', NORMAL = '?size=normal&k=fictional';
// Seen on a public job posting's page (23 Dec 2026, loaded once; the site key and per-load values removed): the badge's own style and its frame's address.
const SEEN = 'width:256px;height:60px;display:block;transition:right 0.3s;position:fixed;bottom:14px;right:-186px;box-shadow:gray 0px 0px 5px;border-radius:2px;overflow:hidden';
const SEEN_FRAME = 'https://www.recaptcha.net/recaptcha/enterprise/anchor?ar=1&co=fictional&hl=en&size=invisible&cb=fictional';
// [what, the box, whether it is a check the person solves]
const SHAPES = [
  ['the badge as a live posting draws it', box(SEEN, `<iframe src="${SEEN_FRAME.replace(/&/g, '&amp;')}" width="256" height="60" frameborder="0"></iframe>`), false],
  ['the invisible check\'s corner badge', box(CORNER, frame(INVISIBLE, 256, 60)), false],
  ['the badge in the other corner', box('position:fixed;bottom:14px;left:4px;width:256px;height:60px', frame(INVISIBLE, 256, 60)), false],
  ['an open picture puzzle in a pinned frame from another site', box(MIDDLE, frame('', 400, 580)), true],
  ['a puzzle as large as that in the badge\'s corner', box('position:fixed;bottom:14px;right:0', frame(INVISIBLE, 400, 580)), true],
  ['a visible "I am not a robot" box, pinned', box(MIDDLE, frame(NORMAL, 304, 78)), true],
  ['a visible box pinned in the badge\'s own corner', box('position:fixed;bottom:14px;right:0', frame(NORMAL, 304, 78)), true],
  ['a visible box as small as the badge, pinned in its corner', box(CORNER, frame(NORMAL, 256, 60)), true],
  ['a visible box in the page', box('margin:20px', frame(NORMAL, 304, 78)), true],
  ['a check over the whole window', box(OVER, frame('', 304, 78)), true],
  ['an invisible kind pinned in the middle of the window', box(MIDDLE, frame(INVISIBLE, 256, 60)), true],
  ['a frame whose address cannot be read', box(CORNER, '<iframe width="256" height="60"></iframe>'), true],
  ['a corner box with a button of its own', box(CORNER, frame(INVISIBLE, 256, 60), '<button type="button">Continue</button>'), true],
  ['a corner box with words of the page', box(CORNER, frame(INVISIBLE, 256, 60), '<p>Confirm you are a person</p>'), true],
];

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

test('only an invisible check\'s proven corner badge is no check; a box, a puzzle, a full-page check and anything unreadable are', {timeout: 140000}, clocked(120000, async () => {
  onHang(() => browser.close());
  const page = await browser.newPage({viewport: {width: 1200, height: 900}});
  let body = '';
  await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: route.request().url() === HOST ? `<!doctype html><form><label for="n">Name</label><input id="n" required></form>${body}` : '<!doctype html>'}));
  for (const [what, html, isCheck] of SHAPES) {
    at(what);
    body = html;
    await page.goto(HOST);
    const read = [...fs.readdirSync(`${EXTENSION_DIR}/page`).filter(file => file.endsWith('.js')).map(file => `page/${file}`), 'i18n-format.js', 'panel-i18n.js', 'panel-form.js'];   // the reader's own helpers first
    for (const file of read) await page.addScriptTag({content: fs.readFileSync(`${EXTENSION_DIR}/${file}`, 'utf8')});
    const listed = await page.evaluate(() => window.__jobadabraPanelForm.fields().filter(window.__jobadabraPanelForm.isSyntheticCaptcha).length);
    assert.deepEqual([listed, await page.evaluate(siteCheckIn)], [isCheck ? 1 : 0, isCheck], what);
  }
}));
