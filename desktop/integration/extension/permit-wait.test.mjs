// Integration test (extension layer): a held permit question is answered in a real page once its Location is picked, and again when the place changes (A157, via coordinator 27, 22 Dec 2026).
// Real: a headless Chromium, the page scripts' own single-field fill and read-back, the re-ask logic (extension/permit-wait.js). Stood in: the answer call (the table's answer per place).
/* global window */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import path from 'node:path';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {clearOne, permitWait} from '../../../extension/permit-wait.js';

const Q = 'Will you require employer sponsorship?';
const select = (id, label, options) => `<p><label for="${id}">${label}</label> <select id="${id}" name="${id}"><option value="">Select…</option>${options.map(o => `<option>${o}</option>`).join('')}</select></p>`;
const PAGE = `<!doctype html><html lang="en"><body><form>${select('location', 'Location', ['Zurich', 'London'])}${select('sponsor', Q, ['Yes', 'No'])}</form></body></html>`;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('Location open: held. Zurich: No. London: Yes. The person\'s own answer stays', clocked(60000, async () => {
  const page = await browser.newPage();
  await page.setContent(PAGE);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  const kept = {};
  const wait = permitWait({
    read: (_tab, ids) => page.evaluate(list => Object.fromEntries(list.map(id => [id, window.__jobadabraReadBack.shownFor(id)])), ids),
    ask: async (_tab, body) => ({answers: [{field: 'sponsor', use: 'fill', computed: 'work_table', value: body.filled_fields[0].value === 'Zurich' ? 'No' : 'Yes'}]}),
    fill: (_tab, label, value) => page.evaluate(([l, v]) => window.__jobadabraFillOne(l, v), [label, value]),
    clear: (_tab, field) => page.evaluate(clearOne, field),
    typing: async () => false,
    store: {get: async key => kept[key], set: async (key, value) => { kept[key] = value; }},
  });
  const sponsor = () => page.locator('#sponsor').inputValue({timeout: capOf(10000)});
  await wait.note({id: 1}, [{field: 'sponsor', use: 'kind', value: '', waits_on: 'location'}], [{field: 'sponsor', label: Q, type: 'select', options: ['Yes', 'No']}], {location: 'Location'});
  await wait.again({id: 1});
  assert.equal(await sponsor(), '');
  await page.selectOption('#location', 'Zurich');
  await wait.again({id: 1});
  assert.equal(await sponsor(), 'No');
  await page.selectOption('#location', 'London');
  await wait.again({id: 1});
  assert.equal(await sponsor(), 'Yes', 'our own answer follows the place');
  await page.selectOption('#sponsor', 'No');
  await page.selectOption('#location', 'Zurich');
  await page.selectOption('#location', 'London');
  await wait.again({id: 1});
  assert.equal(await sponsor(), 'No', 'the person\'s answer is never changed');
}));
