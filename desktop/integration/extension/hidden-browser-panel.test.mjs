// In the app's hidden browser the page's own panel stays a small pill (A137, seen live 0.9.87): the live view of that tab showed the open card over the form, the same
// questions the drawer beside it already lists. Elsewhere it opens by itself as before. The real panel (every script in its order) in a headless Chromium, with a stand-in worker.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {keepPanelAway} from '../../lib/panel-away.js';
import {PANEL_FILES} from '../../../extension/panel-files.js';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const source = name => fs.readFileSync(new URL(`../../../extension/${name}`, import.meta.url), 'utf8');
const PAGE_FILES = ['page/deep-dom.js', 'page/skeleton.js', 'page/required-mark.js', 'page/typed-check.js', 'page/read-back.js', 'page/label-before.js', 'page/coverage.js', 'page/option-groups.js', 'page/open-asks.js', 'page/review-payload.js'];
const FORM = `<body style="margin:0;font:14px sans-serif">${['First name', 'Last name', 'Email'].map((name, i) => `<label style="display:block;margin:20px">${name} <input required value="${['Mara', 'Lindqvist', 'mara@mailbox.test'][i]}"></label>`).join('')}</body>`;
const TEST_MS = 40000;

test('A137: the hidden browser\'s panel stays a pill, also when the app shows a field; a person\'s own tab opens it', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  at('starting Chromium');
  const browser = await chromium.launch();
  onHang(() => browser.close());
  try {
    const shown = async owned => {
      const page = await browser.newPage({viewport: {width: 900, height: 700}});
      await page.route('**/*', route => route.fulfill({status: 200, contentType: 'text/html', body: FORM}));
      await page.goto('https://jobs.example.test/apply');
      await page.evaluate(hidden => {
        document.documentElement.setAttribute('data-jobadabra-page', 'form');   // the worker's word for what the page is
        const session = {id: 's1', kind: 'form', title: 'Platform Engineer', company: 'Fable Systems', status: 'done', live: false};
        let shows = 2;   // the app's "Open in form" reaches the page in the reply to its review report, twice
        window.chrome = {runtime: {id: 'stand-in', onMessage: {addListener: () => {}}, getURL: name => name, getManifest: () => ({version: '0.0.0'}),
          sendMessage: async message => message.type === 'panelAllowed' ? {ok: true, owned: hidden}
            : message.type === 'panelJob' ? {connected: true, job: {title: 'Platform Engineer', company: 'Fable Systems'}, session}
              : message.type === 'review' ? (window.reviewed = (window.reviewed || 0) + 1, shows-- > 0 ? {session, commands: [{focus: 'Email'}]} : {session}) : {session}}};
      }, owned);
      for (const name of [...PAGE_FILES, ...PANEL_FILES]) await page.addScriptTag({content: source(name)});
      const pill = page.locator('#jobadabra-review-host .pill');
      await pill.waitFor({state: 'visible'});
      await page.waitForFunction(() => document.querySelector('#jobadabra-review-host').shadowRoot.querySelector('.pill b')?.textContent);   // the panel read the form
      const open = () => page.evaluate(() => !document.querySelector('#jobadabra-review-host').shadowRoot.querySelector('.card').hidden);
      // Wait for the state each side must reach: the person's tab opens by itself; the hidden browser's has had its two shows and still holds the pill.
      if (!owned) await page.waitForFunction(() => !document.querySelector('#jobadabra-review-host').shadowRoot.querySelector('.card').hidden);
      else await page.waitForFunction(() => window.reviewed >= 3);   // the third report starts only after both shows were handled
      if (process.env.PANEL_PICTURE) await page.screenshot({path: `${process.env.PANEL_PICTURE}-${owned ? 'hidden-browser' : 'own-tab'}.png`});
      const seen = {open: await open()};
      await pill.click();
      seen.afterPress = await open();
      // 27, 23 Dec 2026: away only while the app's drawer shows this page (lib/panel-away.js); a person's own tab never listens to it.
      const over = keepPanelAway(await page.context().newCDPSession(page));
      if (owned) await pill.waitFor({state: 'hidden'}); else await page.evaluate(() => new Promise(done => { document.addEventListener('jobadabra-live-shown', () => done(), {once: true}); }));
      seen.away = !(await pill.isVisible());
      if (process.env.PANEL_PICTURE) await page.screenshot({path: `${process.env.PANEL_PICTURE}-${owned ? 'hidden-browser' : 'own-tab'}-away.png`});
      over();
      await pill.waitFor({state: 'visible'});
      await page.close();
      return seen;
    };
    assert.deepEqual(await shown(false), {open: true, afterPress: false, away: false}, 'a tab of the person\'s own Chrome: the card opens by itself, the pill folds it');
    assert.deepEqual(await shown(true), {open: false, afterPress: true, away: true}, 'the hidden browser: a pill, which the person can still open');
  } finally { await browser.close(); }
}));
