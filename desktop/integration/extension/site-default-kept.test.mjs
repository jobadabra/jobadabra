// Guard: data — a value the site put in a form by itself (a country guessed from the visitor's address, a preset) is never kept as the person's answer; what they typed, picked or gave in the app is.
// Why (24 Dec 2026, seen in a kept form): "Indonesia" and "+62", guessed by a site, were kept as theirs, and what is theirs outranks every saved fact.
// A real Chromium (headless, never a window) and the real live view with real keys, read as the app reads it into the kept form. Made-up values on a local page.
/* global document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {clocked} from '../../e2e/lib/test-clock.mjs';
import {attachLive, handoffOf} from '../../ready-fill/live.mjs';
import {CHOOSE} from '../../ready-fill/page-fields.mjs';
import {createKeptForms} from '../../lib/kept-forms.js';

const FORM = `<!doctype html><title>Apply</title><form>
<label for="dial">Phone country code</label><select id="dial"><option value="">Choose</option><option>Indonesia</option><option>Romania</option></select>
<label for="phone">Contact phone</label><input id="phone"><label for="town">Town</label><input id="town"><label for="notice">Notice period</label><input id="notice">
<label for="team">Team size</label><input id="team"><label for="where">Country you live in</label><select id="where"><option value="">Choose</option><option>Indonesia</option><option>Portugal</option></select></form>
<script>dial.value = 'Indonesia'; phone.value = '+62'; town.value = 'Denpasar'; where.value = 'Indonesia';</script>`;
const JOB = 'https://jobs.example.test/apply?job=1';

let browser;
before(async () => { browser = await chromium.launch({headless: true}); });
after(async () => { await browser?.close(); });

test('only what the person did is theirs; the site\'s own untouched values are not kept', clocked(60000, async () => {
  const page = await browser.newPage(), kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-site-default-')));
  await page.setContent(FORM);
  await page.evaluate(() => { const e = document.getElementById('team'); e.value = 'Six'; e.dataset.jobadabraGave = 'Six'; e.setAttribute('data-jobadabra-filled', ''); });   // our fill's
  let hand; await attachLive({send: () => {}, onMessage: fn => { hand = fn; }, onClose: () => {}}, await page.context().newCDPSession(page));
  await page.waitForFunction(() => !!globalThis.__jobadabraStood);
  assert.ok(hand);
  await page.click('#notice'); await page.keyboard.type('2 months');
  await page.click('#town'); await page.keyboard.press('End'); await page.keyboard.type('x'); await page.keyboard.press('Backspace');   // looked at, changed and put back: confirmed by their hand
  await page.evaluate(`(${CHOOSE}).call(document.getElementById('where'), 'Indonesia')`);   // picked in the view's own list: the same as the site's, and theirs
  kept.save('s1', JOB, await handoffOf(await page.context().newCDPSession(page), {edits: true}), {byPerson: true});
  const mine = Object.fromEntries(kept.read('s1').answers.map(each => [each.field, each.answer.mine === true]));
  assert.deepEqual(mine, {town: true, notice: true, team: false, where: true}, 'dial and phone are the site\'s: not kept');
  // Why (24 Dec 2026): the run's own look, not a read of their edit, may be the first to see it.
  kept.save('s2', JOB, await handoffOf(await page.context().newCDPSession(page), {edits: true}));
  assert.deepEqual(kept.read('s2').answers.filter(each => each.answer.mine === true).map(each => each.field).sort(), ['notice', 'town', 'where'], 'theirs by the page\'s own word on whose hand it was');
  await page.close();
}));
