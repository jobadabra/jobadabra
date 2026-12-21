// Integration test (extension layer): extension/check-over.js in a real headless browser, on the shapes it has to tell apart. No network: every page is served by the test.
/* global document */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {drawnOver} from '../../../extension/check-over.js';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const PAGE = 'https://jobs.example.test/form', OTHER = 'https://check.example.org/';
const frame = (style, src = OTHER) => `<iframe src="${src}" style="border:0;${style}"></iframe>`;
const over = 'position:absolute;left:40px;top:40px;z-index:2000000000;';
const SHAPES = {
  'a check drawn over the form': [frame(`${over}width:400px;height:480px`), true],
  'a check in a fixed layer': [`<div style="position:fixed;inset:0;z-index:100">${frame('width:400px;height:300px')}</div>`, true],
  'a box that is part of the form': [frame('width:300px;height:250px'), false],
  'a check that waits hidden': [frame(`${over}width:400px;height:480px;visibility:hidden`), false],
  'a small corner badge': [frame('position:fixed;right:0;bottom:0;z-index:100;width:256px;height:60px'), false],
  'the site\'s own frame': [frame(`${over}width:400px;height:300px`, 'https://jobs.example.test/inner'), false],
  'a frame covered by the page\'s own layer': [`${frame(`${over}width:400px;height:300px`)}<div style="position:fixed;inset:0;z-index:2147483647;background:#fff"></div>`, false],
};

let browser, page, body = '';
before(async () => {
  browser = await chromium.launch({headless: true});
  page = await browser.newPage();
  await page.route(url => url.protocol.startsWith('http'), route => route.fulfill({contentType: 'text/html', body: route.request().url() === PAGE ? body : '<p>inside</p>'}));
});
after(() => browser?.close());

for (const [shape, [html, expected]] of Object.entries(SHAPES)) {
  test(`${shape}: ${expected ? 'stands over the page' : 'does not'}`, async () => {
    body = `<!doctype html><body><h1>Apply</h1>${html}</body>`;
    await page.goto(PAGE);
    assert.equal(await page.evaluate(drawnOver), expected);
  });
}
