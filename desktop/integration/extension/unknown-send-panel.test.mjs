// After a Send whose result is not known, the page's own panel says so in its first line, open and folded (A154, 22 Dec 2026): never "Ready to submit", never a bare count that reads as ready.
// The real panel (every script in its order) over a filled form in a headless Chromium, with a stand-in for the extension's worker.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {PANEL_FILES} from '../../../extension/panel-files.js';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const source = name => fs.readFileSync(new URL(`../../../extension/${name}`, import.meta.url), 'utf8');
const PAGE_FILES = ['page/deep-dom.js', 'page/skeleton.js', 'page/required-mark.js', 'page/typed-check.js', 'page/read-back.js', 'page/label-before.js', 'page/coverage.js', 'page/option-groups.js', 'page/open-asks.js', 'page/review-payload.js'];
const FORM = `<body style="margin:0;font:14px sans-serif">${['First name', 'Last name', 'Email'].map((name, i) => `<label style="display:block;margin:20px">${name} <input required value="${['Mara', 'Lindqvist', 'mara@mailbox.test'][i]}"></label>`).join('')}</body>`;
const TEST_MS = 30000;

test('A154: after a Send with no known result the panel says "Not confirmed yet", open and folded', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  at('starting Chromium');
  const browser = await chromium.launch();
  onHang(() => browser.close());
  try {
    const said = async resultUnknown => {
      const page = await browser.newPage({viewport: {width: 900, height: 700}});
      await page.route('**/*', route => route.fulfill({status: 200, contentType: 'text/html', body: FORM}));
      await page.goto('https://jobs.example.test/apply');
      await page.evaluate(unknown => {
        document.documentElement.setAttribute('data-jobadabra-page', 'form');   // the worker's word for what the page is
        const session = {id: 's1', kind: 'form', title: 'Platform Engineer', company: 'Fable Systems', status: 'done', live: false, ...(unknown ? {resultUnknown: true} : {})};
        window.chrome = {runtime: {id: 'stand-in', onMessage: {addListener: () => {}}, getURL: name => name, getManifest: () => ({version: '0.0.0'}),
          sendMessage: async message => message.type === 'panelAllowed' ? {ok: true} : message.type === 'panelJob' ? {connected: true, job: {title: 'Platform Engineer', company: 'Fable Systems'}, session} : {session}}};
      }, resultUnknown);
      for (const name of [...PAGE_FILES, ...PANEL_FILES]) await page.addScriptTag({content: source(name)});
      const line = page.locator('#jobadabra-review-host .progress-line b');
      await line.waitFor({state: 'visible'});
      await page.waitForFunction(unknown => document.querySelector('#jobadabra-review-host').shadowRoot.querySelector('.unknown-note').hidden === !unknown, resultUnknown);
      if (process.env.PANEL_PICTURE) await page.locator('#jobadabra-review-host .card').screenshot({path: `${process.env.PANEL_PICTURE}-${resultUnknown ? 'unknown' : 'ready'}.png`});
      const words = {open: await line.innerText(), pill: await page.locator('#jobadabra-review-host .pill b').textContent()};
      await page.close();
      return words;
    };
    assert.deepEqual(await said(false), {open: 'Ready to submit', pill: 'Ready to submit'}, 'a filled form nobody sent still says it is ready');
    assert.deepEqual(await said(true), {open: 'Not confirmed yet', pill: 'Not confirmed yet'});
  } finally { await browser.close(); }
}));
