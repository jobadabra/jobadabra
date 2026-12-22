// Guard: safety — a form a site refused turns Ready only when its required boxes really are filled: an unticked required consent counts as empty (a checkbox always has a value), ticking another box changes nothing, and unticking takes it back
// (A199, 22 Dec 2026). The real page read (ready-fill/live.mjs pageFacts) in headless Chrome against the app's own watcher (lib/named-refusal.js). A made-up form; nothing is sent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {createAfterEdit} from '../../lib/named-refusal.js';
import {pageFacts} from '../../ready-fill/live.mjs';

const TEST_MS = 60000;   // a hang guard: the run takes a few seconds
const FORM = `<!doctype html><form><label for="name">Name</label><input id="name" required value="Sam Example">
<label><input type="checkbox" id="news"> Send me news</label><label><input type="checkbox" id="consent" required> Data Consent: I agree</label></form>`;

test('an unticked required consent is empty; ticking it turns the form Ready and unticking takes it back', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  at('the browser');
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close()); t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(FORM);
  const cdp = await page.context().newCDPSession(page);
  const row = {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', refusedAt: 1}};
  const did = [];
  let looked = () => {};
  const edited = createAfterEdit({item: () => row, left: async () => { const left = (await pageFacts(cdp)).left.length; setImmediate(looked); return left; }, wait: 1, log: () => {},
    goOn: async () => { did.push('ready'); row.background = {...row.background, state: 'ready_for_review', reason: ''}; },
    back: async () => { did.push('not sent'); row.background = {...row.background, state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'}; }});
  const after = async (what, act) => { at(what); await act(); const read = new Promise(resolve => { looked = resolve; }); edited('s'); await read; };
  await after('another box ticked', () => page.check('#news'));
  assert.deepEqual(did, [], 'ticking another box fills nothing that was required');
  await after('the consent ticked', () => page.check('#consent'));
  assert.deepEqual(did, ['ready']);
  await after('the consent unticked', () => page.uncheck('#consent'));
  assert.deepEqual(did, ['ready', 'not sent']);
}));
