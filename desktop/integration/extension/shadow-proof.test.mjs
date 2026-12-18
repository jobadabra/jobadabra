/* global window */
// Guard: safety — the check before an automatic send (extension/background-submit.js) reads a form built of web components like any other: an empty required field inside a shadow root is never
// "complete", a filled one is, and the one Submit button inside the shadow root is the one found, shown on top and tagged for the press. Why (18 Dec 2026, owner's QA report #01): every reader
// looked in the light DOM only; such a form had no fields to check (so never complete) and no button to press. Real headless Chrome; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {automaticPress, submissionPage} from '../../../extension/background-submit.js';

const FORM = value => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title></head><body><h1>Apply</h1><apply-form></apply-form><script>
customElements.define('apply-email', class extends HTMLElement { connectedCallback() { this.attachShadow({mode: 'open'}).innerHTML = '<label for="email">Email *</label><input id="email" type="email" required value="${value ? 'test@example.test' : ''}">'; } });
customElements.define('apply-form', class extends HTMLElement { connectedCallback() {
  const root = this.attachShadow({mode: 'open'});
  root.innerHTML = '<form><label for="first">First name *</label><input id="first" required value="${value ? 'Test' : ''}"><apply-email></apply-email><button type="submit">Send application</button></form>';
  root.querySelector('form').addEventListener('submit', event => event.preventDefault());
} });</script></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function check(filled, radios = false) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: FORM(filled)}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    if (radios) await page.evaluate(() => {
      for (const attrs of ['checked', 'aria-required="true"']) {
        const host = window.document.createElement('div');
        host.attachShadow({mode: 'open'}).innerHTML = '<input type="radio" name="answer" ' + attrs + '>';
        window.document.body.append(host);
      }
    });
    const seen = await page.evaluate(`(${submissionPage})('inspect', {control: 'Send application'})`);
    if (!filled || radios) return {seen};
    const ready = await page.evaluate(`(${submissionPage})('press', {control: 'Send application', seal: ${JSON.stringify(seen.seal)}, mode: 'auto'})`);
    const press = ready.ready ? await page.evaluate(`(${automaticPress})(${JSON.stringify(ready.token)})`) : null;
    return {seen, ready, press, sent: await page.evaluate(() => window.__sent === true)};
  } finally { await page.close(); }
}

test('an empty required field inside a shadow root is never complete', async () => {
  const {seen} = await check(false);
  assert.equal(seen.requiredComplete, false);
  assert.equal(seen.snapshot.inputs, 2, 'positive control: both fields in the shadow roots were read');
});

test('a filled shadow-root form is complete, its one Submit button is found on top and tagged, and the press goes only through the floor', async () => {
  const {seen, ready, press} = await check(true);
  assert.deepEqual([seen.requiredComplete, seen.safe], [true, true]);
  assert.equal(ready.ready, true, 'the button inside the shadow root was tagged');
  assert.deepEqual(press, {pressed: false, why: 'no_floor'}, 'the tag was found again; without the press floor (page/submit-press.js) nothing is pressed');
});

test('an answer in another shadow tree cannot satisfy a required radio group of the same name', async () => {
  const {seen} = await check(true, true);
  assert.equal(seen.snapshot.inputs, 4);
  assert.equal(seen.requiredComplete, false);
});

test('a starred legend inside each shadow tree needs its own answer', async () => {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: FORM(true)})); await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    await page.evaluate(() => {
      for (const checked of [true, false]) {
        const host = window.document.createElement('div');
        host.attachShadow({mode: 'open'}).innerHTML = '<fieldset><legend>Work permit *</legend><input type="radio" name="work"></fieldset>';
        host.shadowRoot.querySelector('input').checked = checked;
        window.document.body.append(host);
      }
    });
    const inspect = () => page.evaluate(`(${submissionPage})('inspect', {control: 'Send application'})`);
    const before = await inspect();
    assert.equal(before.requiredComplete, false);
    const press = await page.evaluate(`(${submissionPage})('press', {control: 'Send application', seal: ${JSON.stringify(before.seal)}, mode: 'auto'})`);
    assert.equal(press.ready, false);
    await page.evaluate(() => { window.__jobadabraDeep.all('[name=work]')[1].checked = true; });
    assert.equal((await inspect()).requiredComplete, true);
  } finally { await page.close(); }
});
