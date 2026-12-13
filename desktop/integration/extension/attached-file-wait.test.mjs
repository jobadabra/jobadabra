/* global window */
// The judge waits for a file we attached to show on the page before a form is judged (extension/form-ready.js attachedFilesShown, extension/page/asked-fields.js filesShown).
// Why (13 Dec 2026, measured in the practice app): an upload field that shows the CV's name 6 s after the attach was judged in between, "the CV is missing", and the finished form went back to the
// person in 4 of 4 runs; read again 3 to 4 s later it was ready. The wait ends on the page's own state; its ceiling only bounds a page that never shows the name. It can only delay a judgment.
// Real Chrome on the recorded page's own HTML; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {functionSource} from '../../e2e/ladder-capture.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {timing} from '../../../extension/form-ready.js';

const CV = {data: Buffer.from('%PDF cv').toString('base64'), name: 'cv.pdf', type: 'application/pdf'};
const recorded = fs.readFileSync(new URL('../../e2e/recorded/upload-widget-counted-once-1/form.html', import.meta.url), 'utf8');
const NEVER = recorded.replace(/setTimeout\(\(\) => \{ wrapper\.innerHTML = .*\}, 6000\);/, '');

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** The page with our page files in, the CV attached by the extension's own upload step unless `attach` is false; `ceiling` is the longest wait. -> {page, wait(): {waited, shown}, state(): the Resume/CV row's state as the judge reads it}. */
async function open(html, {attach = true, ceiling = timing.fileMs} = {}) {
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
  await page.goto('https://jobs.example.com/apply');
  for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  if (attach) await page.evaluate(file => window.__jobadabraUpload.fill({resume: file}), CV);
  return {page, wait: () => page.evaluate(ms => window.__jobadabraAsked.filesShown(ms), ceiling),
    state: async () => (await page.evaluate(functionSource('account-fill.js', 'export function accountSketch'))).controls.find(item => item.label === 'Resume/CV')?.state};
}

test('a page that shows the file\'s name 6 s after the attach is read once the name is there, not at the ceiling', async () => {
  const {page, wait, state} = await open(recorded);
  assert.equal(await state(), '', 'before the wait the judge would read the CV as not there');
  const done = await wait();
  assert.equal(done.shown, true);
  assert.equal(await state(), 'filled');
  assert.ok(done.waited < timing.fileMs, `ended by the page, not by the ceiling: ${done.waited} ms`);
  await page.close();
});

test('a page that never shows the name is judged as today after the ceiling, and that field is not waited for again', async () => {
  const {page, wait, state} = await open(NEVER, {ceiling: 400});
  assert.equal((await wait()).shown, false);
  assert.equal(await state(), '', 'the judge still reads the CV as not there: the form goes to the person, never sent');
  assert.equal((await wait()).waited, 0, 'the second look at the page does not wait again');
  await page.close();
});

test('a page we attached no file to, and one whose file already shows, do not wait', async () => {
  const none = await open(recorded, {attach: false});
  assert.deepEqual(await none.wait(), {waited: 0, shown: true});
  await none.page.close();
  const plain = await open(fs.readFileSync(new URL('../../e2e/recorded/yes-no-pair-counted-once-1/form.html', import.meta.url), 'utf8'));
  assert.deepEqual(await plain.wait(), {waited: 0, shown: true});
  await plain.page.close();
});
