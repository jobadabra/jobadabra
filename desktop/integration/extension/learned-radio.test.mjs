// Guard: data — what the person's radio question learns is the choice they ended on, never one they had un-chosen before the form swapped the step away.
// Why (#5434): each radio kept its own last state, so A, then B, then A again taught B. A real Chromium (headless) with trusted clicks, the panel's own question reader and learner; stood in: the worker.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const TEST_MS = 60000;   // a hang guard: the browser starts in ~1 s, the page is local
const root = new URL('../../../extension/', import.meta.url);
const group = (question, name, choices) => `<fieldset><legend>${question}</legend>${choices.map(choice => `<label><input type="radio" name="${name}" value="${choice}"> ${choice}</label>`).join('')}</fieldset>`;
// Two forms share a radio name: each is its own group.
const PAGE = `<!doctype html><div id="step"><form>${group('Notice period', 'q', ['Two weeks', 'One month', 'Three months'])}</form><form>${group('Work style', 'q', ['Remote', 'Office'])}</form></div>`;

test('a radio answer changed and changed back, then swapped away: the final choice is learned', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    for (const file of [...PAGE_FILES, 'required-count.js', 'panel-form.js', 'panel-learn.js']) await page.evaluate(fs.readFileSync(new URL(file, root), 'utf8'));
    await page.evaluate(() => {
      window.__sent = [];
      window.__jobadabraPanelLearn.start({send: async message => { window.__sent.push(message); return {ok: true}; }, alive: () => true, form: window.__jobadabraPanelForm});
    });
    const pick = choice => page.check(`input[value="${choice}"]`);
    await pick('Office');
    await pick('Two weeks');
    await pick('One month');
    await pick('Three months');
    await pick('Two weeks');
    const learned = await page.evaluate(() => {
      document.getElementById('step').replaceChildren();   // the form swaps its step in place
      window.dispatchEvent(new Event('pagehide'));
      return window.__sent.filter(message => message.type === 'learned').flatMap(message => message.items.map(item => `${item.label}: ${item.value}`));
    });
    assert.deepEqual(learned.sort(), ['Notice period: Two weeks', 'Work style: Office']);
  } finally {
    await browser.close();
  }
}));
