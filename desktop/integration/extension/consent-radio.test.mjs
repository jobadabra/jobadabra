/* global window, document */
// Guard: data — a consent asked as Yes/No radios or buttons is accepted only when the person's Accept consents setting is on and the AI read it as agreeing; never otherwise (A163).
// Real Chrome on a made-up page, the extension's own page scripts loaded; no network, nothing is sent, nothing is submitted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {mayAcceptConsents} from '../../../extension/fill-settings.js';
import {PAGE_FILES} from '../../../extension/page-files.js';

const PAGE = `<!doctype html><title>Apply</title><form>
<div class="entry"><label for="fn">First name</label><input id="fn" name="fn"></div>
<fieldset><legend>Data Consent</legend><label><input type="radio" name="dc" value="y"> Yes, I consent.</label><label><input type="radio" name="dc" value="n"> No, I do not consent.</label></fieldset>
<div class="entry"><label for="q1">May we keep your data for two years?</label>
<div><button type="button" aria-pressed="false" data-option="yes">Yes</button><button type="button" aria-pressed="false" data-option="no">No</button><input type="checkbox" name="q1" style="display:none"></div></div>
<fieldset><legend>Are you a public official?</legend><label><input type="radio" name="po" value="y"> Yes</label><label><input type="radio" name="po" value="n"> No</label></fieldset>
<button type="submit">Submit application</button></form>
<script>for (const button of document.querySelectorAll('button[data-option]')) button.onclick = () => { for (const other of button.parentElement.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button)); };</script>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function fill(accept, byHand = false, resumed = false) {
  const tab = await browser.newPage();
  await tab.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: PAGE}));
  await tab.goto('https://jobs.example.com/apply');
  for (const file of PAGE_FILES) await tab.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  if (byHand) await tab.evaluate(() => { document.querySelector('input[name=dc][value=n]').checked = true; });
  const buttonField = await tab.evaluate(async () => (await window.__jobadabraDescribeForm()).find(row => /keep your data/.test(row.label))?.field);
  const given = [
    {field: 'radio:dc', question: 'Data Consent', value: 'Yes, I consent.', category: 'legal', use: 'kind', consent: true},
    {field: buttonField, question: 'May we keep your data for two years?', value: 'Yes', category: 'legal', use: 'kind', consent: true},
    {field: 'radio:po', question: 'Are you a public official?', value: 'Yes', category: 'legal', use: 'kind', consent: false}];
  await tab.evaluate(([answers, on]) => window.__jobadabraExtensionFill(answers, {}, null, '', on), [given, mayAcceptConsents({acceptConsents: accept, resumed}, {acceptConsents: accept})]);   // the switch the extension hands the page, decided by its own rule
  const state = await tab.evaluate(() => ({
    consent: document.querySelector('input[name=dc]:checked')?.value || '',
    pressed: [...document.querySelectorAll('button[data-option]')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.option),
    official: document.querySelector('input[name=po]:checked')?.value || ''}));
  await tab.close();
  return state;
}

test('with Accept consents on, a radio consent and a Yes/No-button consent the AI read as agreeing are accepted; a question it did not read as agreeing stays the person\'s', async () => {
  assert.deepEqual(await fill(true), {consent: 'y', pressed: ['yes'], official: ''});
});

test('with Accept consents off, nothing is accepted', async () => {
  assert.deepEqual(await fill(false), {consent: '', pressed: [], official: ''});
});

// Owner, 22 Dec 2026 ("Yes, reopened too"; boxes changed by hand stay the person's): a consent the person already set to No on a reopened form is not turned to Yes.
test('a consent radio the person already set by hand stays as they set it', async () => {
  assert.equal((await fill(true, true)).consent, 'n');
});

// Owner, 22 Dec 2026 ("Yes, reopened too"): a form resumed after an update or reopened is filled like any other, by the same setting, in both directions.
test('a resumed or reopened form follows the setting: on accepts, off accepts nothing, a box set by hand stays', async () => {
  assert.deepEqual(await fill(true, false, true), {consent: 'y', pressed: ['yes'], official: ''});
  assert.deepEqual(await fill(false, false, true), {consent: '', pressed: [], official: ''});
  assert.equal((await fill(true, true, true)).consent, 'n');
});
