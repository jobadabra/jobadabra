// Integration test (extension layer): panel-after.js and after-press-read.js in a real headless browser, on where a site puts its answer after a Send. No network: every page is served by the test.
/* global document, window */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {after, before, test} from 'node:test';
import {composeReading, frameRead, readAfterPress} from '../../../extension/after-press-read.js';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const SCRIPT = readFileSync(new URL('../../../extension/panel-after.js', import.meta.url), 'utf8');
const PAGE = 'https://jobs.example.test/form', INNER = 'https://jobs.example.test/inner';
const LONG = Array.from({length: 80}, (_, i) => `<p>Question ${'abcdefgh'[i % 8]}: tell us about your experience with this part of the work.</p><input>`).join('');
const FORM = `<h1>Apply</h1>${LONG}<div id="below"></div><button type="button" id="send">Send</button><span id="beside"></span><div id="toasts"></div>`;

let browser, page, body = '', inner = '';
before(async () => {
  browser = await chromium.launch({headless: true});
  page = await browser.newPage();
  await page.route(url => url.protocol.startsWith('http'), route => route.fulfill({contentType: 'text/html', body: route.request().url() === PAGE ? body : inner}));
});
after(() => browser?.close());

/** Opens `html`, marks the press in `where` (the page or a frame), lets `answer` run there, and gives the reading the judge gets. */
async function reading(html, answer, {where = () => page.mainFrame(), wait = 400} = {}) {
  body = html;
  await page.goto(PAGE);
  for (const frame of page.frames()) await frame.addScriptTag({content: SCRIPT});
  const pressAt = await page.evaluate(() => Date.now());   // clock: relative, compared only with when this page's own documents began
  await where().evaluate(() => window.__jobadabraAfterPress.start());
  if (answer) await where().evaluate(answer);
  await page.waitForTimeout(wait);
  const frames = [];
  for (const [frameId, frame] of page.frames().entries()) frames.push({frameId, result: await frame.evaluate(frameRead)});
  return composeReading(frames, pressAt);
}
const SAID = /We could not accept your application/;

test('a message under a long form comes first, though it is far past the page\'s first 1,500 characters', async () => {
  const read = await reading(FORM, () => { document.getElementById('below').textContent = 'We could not accept your application.'; });
  assert.match(read.text.slice(0, 200), SAID);
});
test('a line beside the button that only becomes visible is news', async () => {
  const read = await reading(FORM.replace('<span id="beside"></span>', '<span id="beside" style="display:none">We could not accept your application.</span>'), () => { document.getElementById('beside').style.display = ''; });
  assert.match(read.text.slice(0, 200), SAID);
});
test('a toast that is gone again before the read is still told', async () => {
  const read = await reading(FORM, () => {
    const toast = document.body.appendChild(document.createElement('div'));
    toast.textContent = 'We could not accept your application.';
    setTimeout(() => toast.remove(), 600);
  }, {wait: 1200});
  assert.match(read.text.slice(0, 200), SAID);
});
test('an answer inside a frame that appeared after the press is read', async () => {
  inner = '<p>We could not accept your application.</p>';
  const read = await reading(FORM, `const f = document.body.appendChild(document.createElement('iframe')); f.src = '${INNER}';`, {wait: 1200});
  assert.match(read.text, SAID);
});
test('a form inside a frame: the frame says what is new in it', async () => {
  inner = '<button type="button">Send</button><div id="out"></div>';
  const read = await reading(`<h1>Apply</h1><iframe src="${INNER}" width="600" height="300"></iframe>`, () => { document.getElementById('out').textContent = 'We could not accept your application.'; },
    {where: () => page.frames()[1]});
  assert.match(read.text.slice(0, 200), SAID);
});
test('a page that did not change after the press has nothing new: the same text as before, a countdown and an old frame are not news', async () => {
  inner = '<p>Protected by a checker. Terms apply.</p>';
  const read = await reading(`${FORM}<p id="clock">Your session ends in 299 seconds</p><iframe src="${INNER}"></iframe>`, () => { document.getElementById('clock').textContent = 'Your session ends in 298 seconds'; });
  assert.doesNotMatch(read.text, /NEW SINCE THE PRESS/);
  assert.doesNotMatch(read.text, /checker/);
});
test('what the person types into an editable box is never counted as the page\'s news', async () => {
  const read = await reading(`${FORM}<div id="box" contenteditable="true"></div>`, () => { document.getElementById('box').textContent = 'my private words'; });
  assert.doesNotMatch(read.text.split('|| THE PAGE:')[0], /private words/);
});

test('a frame the browser may not read does not lose the page: the top page is read alone', async t => {
  const saved = globalThis.chrome, asked = [];
  t.after(() => { globalThis.chrome = saved; });
  globalThis.chrome = {scripting: {executeScript: async ({target}) => {
    asked.push(target.allFrames);
    if (target.allFrames) throw new Error('Cannot access contents of the frame');
    return [{frameId: 0, result: {title: 'Thank you', headings: [], text: 'Your application has been received.', inputs: 0, since: {marked: false, now: [], gone: []}}}];
  }}};
  assert.match((await readAfterPress(7, 1)).text, /has been received/);
  assert.deepEqual(asked, [true, false]);
});
