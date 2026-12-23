// Guard: safety — the review before Send shows only what stands in the form, and a correction changes only the question it names.
// A real Chromium (headless, never a window) on a fictional local form, read and corrected by ready-fill/form-answers.mjs over CDP. Nothing here reaches a real site and nothing is sent.
/* global document, window */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {oncePerDocument} from '../../renderer/review-rows.js';
import {changedSince, readAnswers, setAnswer, setFile} from '../../ready-fill/form-answers.mjs';

const TEST_MS = 45000;   // a hang guard: the browser starts in ~1 s, the page is local
const FORM = `<!doctype html><title>Apply</title><form onsubmit="document.title='SENT';return false">
<label for="name">Full name *</label><input id="name" required value="Ada Example">
<fieldset><legend>Do you have the right to work in France?</legend><label><input type="radio" name="permit" value="1" checked required> Yes</label><label><input type="radio" name="permit" value="0"> No</label></fieldset>
<label for="pay">Expected salary</label><input id="pay" type="number" required value="72000">
<label for="start">Start date</label><input id="start" type="date" value="2027-03-01">
<label for="country">Country</label><select id="country"><option value="">Choose</option><option value="CH">Switzerland</option><option value="FR" selected>France</option></select>
<label for="why">Why us?</label><textarea id="why">First line
second line</textarea>
<label for="site">Website</label><input id="site">
<label><input type="checkbox" id="news" checked> Send me news</label>
<label for="tool">Main tool</label><div><span>Terraform</span><input id="tool" role="combobox" data-jobadabra-picked="terraform"></div>
<label for="level">Level</label><div><span>Select…</span><input id="level" role="combobox" required></div>
<span id="aw">About you</span><div contenteditable="true" aria-labelledby="aw">Six years of on-call.</div>
<span id="hw">How did you hear?</span><button type="button" aria-haspopup="listbox" aria-labelledby="hw" data-jobadabra-picked="linkedin">LinkedIn</button>
<span id="gw">Gender</span><button type="button" aria-haspopup="listbox" aria-labelledby="gw">Select…</button>
<label for="cv">CV</label><input id="cv" type="file" required>
<label for="pw">Password</label><input id="pw" type="password" value="never"><label for="otp">Code</label><input id="otp" autocomplete="one-time-code" value="123456">
<input type="hidden" name="token" value="hidden-token"><button>Submit</button></form><iframe srcdoc="<label for=&quot;extra&quot;>Notice period</label><input id=&quot;extra&quot; value=&quot;3 months&quot;>"></iframe>`;

test('each question is read with the answer the page holds, corrected one at a time, and a change behind the review is named', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const server = http.createServer((_, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(FORM); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close());
  t.after(() => server.close());
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/apply`);
  await page.locator('#cv').setInputFiles({name: 'Ada_CV.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-')});
  const cdp = await page.context().newCDPSession(page);
  at('reading the form');
  const rows = await readAnswers(cdp), of = label => rows.find(row => row.label === label);
  assert.deepEqual(rows.map(row => [row.label, row.kind, row.readable ? row.value : null]), [['Full name *', 'text', 'Ada Example'], ['Do you have the right to work in France?', 'choice', 'Yes'], ['Expected salary', 'number', '72000'],
    ['Start date', 'date', '2027-03-01'], ['Country', 'choice', 'France'], ['Why us?', 'long', 'First line\nsecond line'], ['Website', 'text', ''], ['Send me news', 'tick', 'on'], ['Main tool', 'page', 'Terraform'], ['Level', 'page', null], ['About you', 'page', 'Six years of on-call.'],
    ['How did you hear?', 'page', 'LinkedIn'], ['Gender', 'page', null],
    ['CV', 'file', 'Ada_CV.pdf'], ['Notice period', 'text', '3 months']], 'the page\'s order; no password, code or hidden field; a menu whose choice cannot be told says so, never its placeholder');
  assert.deepEqual(rows.filter(row => row.required).map(row => row.label), ['Full name *', 'Do you have the right to work in France?', 'Expected salary', 'Level', 'CV']);
  assert.deepEqual(of('Country').options, ['Switzerland', 'France']);
  at('correcting');
  const put = (label, value) => setAnswer(cdp, {id: of(label).id, label, value});
  for (const [label, value] of [['Full name *', 'Ada B. Example'], ['Do you have the right to work in France?', 'No'], ['Expected salary', '75000'], ['Start date', '2027-04-01'], ['Country', 'Switzerland'], ['Why us?', 'Shorter.'], ['Website', 'https://ada.example'], ['Send me news', ''], ['Notice period', '1 month']]) {
    assert.deepEqual(await put(label, value), {ok: true, value}, label);
  }
  assert.equal((await put('Country', 'Atlantis')).why, 'refused', 'only the form\'s own options');
  assert.equal((await put('Main tool', 'Ansible')).why, 'refused', 'a menu the page draws is changed in the live page');
  assert.equal((await setAnswer(cdp, {id: of('Website').id, label: 'Full name *', value: 'x'})).why, 'gone', 'never into another question');
  assert.deepEqual(await put('Expected salary', ''), {ok: true, value: ''}, 'a required answer can be emptied: the form is then no longer ready');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-review-')), 'Ada_CV_2.pdf'), slots = [];
  fs.writeFileSync(file, '%PDF-');
  assert.deepEqual([await setFile(cdp, {id: of('CV').id, label: 'CV'}, file, {onSlot: slot => slots.push(slot)}), slots], [{ok: true}, [{slot: 'cv', label: 'CV', alone: true}]]);
  assert.equal((await readAnswers(cdp)).find(row => row.label === 'CV').value, 'Ada_CV_2.pdf');
  assert.equal((await setFile(cdp, {id: of('Website').id, label: 'Website'}, file)).why, 'gone', 'only into a file box');
  at('comparing');
  const now = await readAnswers(cdp);
  assert.deepEqual(changedSince(now, now), []);
  await page.evaluate(() => { document.getElementById('site').value = 'https://other.example'; document.getElementById('why').insertAdjacentHTML('beforebegin', '<label for="new">A new question</label><input id="new">'); });
  assert.deepEqual(changedSince(now, await readAnswers(cdp)), ['A new question', 'Website']);
  assert.equal(await page.title(), 'Apply', 'nothing was sent');
}));

// A Yes/No drawn as the page's own buttons (the recorded shape desktop/e2e/recorded/ashby-yes-no-buttons-1): no input holds it, so the review once said nothing of it.
test('a question answered with the page\'s own buttons is in the review with what is chosen, in the form\'s order', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const root = new URL('../../../', import.meta.url), form = fs.readFileSync(new URL('desktop/e2e/recorded/ashby-yes-no-buttons-1/form.html', root), 'utf8');
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage(), cdp = await page.context().newCDPSession(page), WORK = 'Are you authorized to work in the country where the job is located?';
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: form}));
  await page.goto('http://jobs.example.test/apply');
  await page.evaluate(() => { globalThis.__jobadabraNoGuard = true; });   // as the extension sets it (extension/fill-one.js)
  for (const file of PAGE_FILES) await page.evaluate(fs.readFileSync(new URL(`extension/${file}`, root), 'utf8'));
  at('reading before and after the press');
  const row = async () => (await readAnswers(cdp)).find(each => each.label === WORK), before = await readAnswers(cdp);
  assert.deepEqual([(await row()).kind, (await row()).value], ['page', '']);
  await page.locator('.ashby-application-form-field-entry', {hasText: WORK}).getByRole('button', {name: 'Yes'}).click();
  assert.equal((await row()).value, 'Yes');
  const after = await readAnswers(cdp);
  assert.deepEqual(changedSince(before, after), [WORK], 'Send sees that change too');
  const tops = await page.evaluate(labels => labels.map(label => document.body.innerText.indexOf(label)), after.filter(each => each.label.length > 25).map(each => each.label));
  assert.deepEqual(tops, [...tops].sort((a, b) => a - b), 'the form\'s order');
  assert.equal((await setAnswer(cdp, {id: (await row()).id, label: WORK, value: 'No'})).why, 'refused', 'the page\'s own buttons are pressed in the live page');
}));

// Lever draws a question's title in a block beside its box, no <label>: the review once showed the field's name ("cards[…][field0]") beside "No".
test('a question titled by a block beside its box is read by that title, never by the field name', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const root = new URL('../../../', import.meta.url), form = fs.readFileSync(new URL('desktop/e2e/recorded/lever-sibling-title-1/form.html', root), 'utf8');
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage(), cdp = await page.context().newCDPSession(page);
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: form}));
  await page.goto('http://jobs.example.test/apply');
  await page.evaluate(() => { globalThis.__jobadabraNoGuard = true; });
  for (const file of PAGE_FILES) await page.evaluate(fs.readFileSync(new URL(`extension/${file}`, root), 'utf8'));
  at('reading');
  const labels = (await readAnswers(cdp)).map(row => row.label);
  assert.deepEqual(labels.filter(label => /cards\[|\[field\d/.test(label)), [], `no field name shown as a question: ${labels.join(' | ')}`);
}));

// The same Lever form in an iframe: its frame is read in its main world, where the fill's kit stands, so the titles and the page-button answers are the page's own.
test('a frame is read with the fill kit too: its sibling title is the question, not the field name', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const root = new URL('../../../', import.meta.url), form = fs.readFileSync(new URL('desktop/e2e/recorded/lever-sibling-title-1/form.html', root), 'utf8');
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage(), cdp = await page.context().newCDPSession(page);
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: new URL(route.request().url()).pathname === '/inner' ? form : '<!doctype html><title>Apply</title><iframe src="/inner"></iframe>'}));
  await page.goto('http://jobs.example.test/apply');
  await page.waitForFunction(() => document.querySelector('iframe')?.contentDocument?.querySelector('form'));
  await page.evaluate(() => { globalThis.__jobadabraNoGuard = true; });
  const inner = page.frames().find(frame => frame.url().endsWith('/inner'));
  await inner.evaluate(() => { globalThis.__jobadabraNoGuard = true; });
  for (const file of PAGE_FILES) await inner.evaluate(fs.readFileSync(new URL(`extension/${file}`, root), 'utf8'));
  at('reading the frame');
  const labels = (await readAnswers(cdp)).map(row => row.label);
  assert.ok(labels.length > 3, `the frame's questions are read: ${labels.join(' | ')}`);
  assert.deepEqual(labels.filter(label => /cards\[|\[field\d/.test(label)), [], `no field name shown as a question: ${labels.join(' | ')}`);
}));

// Why (A107, 22 Dec 2026, live): the list before Send asked one question twice ("Left empty" and "Yes") and showed our own panel's "Remember" box as the form's. A yes/no pair whose two buttons
// share no name is one question, and nothing of ours is ever read as the form.
const PAIRS = `<!doctype html><title>Apply</title><form>
<fieldset><legend>Do you have the right to work in France?</legend><label><input type="radio" id="a-0"> Yes</label><label><input type="radio" id="a-1"> No</label></fieldset>
<div role="radiogroup" aria-label="Are you over 18?"><label><input type="radio" name="x1" checked> Yes</label><label><input type="radio" name="x2"> No</label></div>
<fieldset><legend>Two questions in one box</legend><fieldset><legend>Remote?</legend><label><input type="radio" name="r" checked> Yes</label><label><input type="radio" name="r"> No</label></fieldset>
<fieldset><legend>Relocate?</legend><label><input type="radio" name="m"> Yes</label><label><input type="radio" name="m" checked> No</label></fieldset></fieldset></form>
<div id="jobadabra-review-host"></div><script>document.getElementById('jobadabra-review-host').attachShadow({mode: 'open'}).innerHTML = '<label><input type="checkbox" checked> Remember</label>';</script>`;

test('a yes/no pair is one question, and our own panel is never read as the form', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(PAIRS);
  const cdp = await page.context().newCDPSession(page), rows = await readAnswers(cdp);
  assert.deepEqual(rows.map(row => [row.label, row.value]), [['Do you have the right to work in France?', ''], ['Are you over 18?', 'Yes'], ['Remote?', 'Yes'], ['Relocate?', 'No']]);
  assert.deepEqual(rows.map(row => row.kind), ['page', 'page', 'choice', 'choice']);
  // Buttons with no shared name stay the live page's: a click from here would leave both chosen.
  assert.equal((await setAnswer(cdp, {id: rows[1].id, label: rows[1].label, value: 'No'})).why, 'refused');
  assert.equal(await page.evaluate(() => document.querySelectorAll('[name=x2]:checked').length), 0, 'nothing was clicked');
}));

const recorded = name => fs.readFileSync(new URL(`../../e2e/recorded/${name}/form.html`, import.meta.url), 'utf8');
async function withKit(t, html) {
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(html);
  for (const file of PAGE_FILES) await page.addScriptTag({path: fileURLToPath(new URL(`../../../extension/${file}`, import.meta.url))});
  return {page, cdp: await page.context().newCDPSession(page)};
}
const documents = async cdp => oncePerDocument((await readAnswers(cdp)).filter(row => row.doc || row.kind === 'file')).map(row => [row.doc, row.value]);

test('a CV and a letter are named by what they are, never by the page\'s own upload buttons', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  at('the letter typed beside the upload buttons');
  const {page, cdp} = await withKit(t, recorded('letter-box-behind-button-1'));
  assert.deepEqual(await documents(cdp), [['cv', ''], ['letter', '']], 'nothing is in yet: each is asked once');
  await page.locator('#resume').setInputFiles({name: 'Ada_CV.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-')});
  await page.evaluate(() => { [...document.querySelectorAll('.file-upload button')].at(-1).click(); });
  await page.locator('#cover_letter_text').fill('Dear team');
  assert.deepEqual(await documents(cdp), [['cv', 'Ada_CV.pdf'], ['letter', 'Dear team']]);
  const letter = (await readAnswers(cdp)).find(row => row.value === 'Dear team');
  assert.deepEqual(await setAnswer(cdp, {id: letter.id, label: letter.label, value: 'Dear all'}), {ok: true, value: 'Dear all'}, 'changed in its own box');
  assert.ok((await page.evaluate(() => window.__jobadabraFieldValues())).some(row => row.value === 'Ada_CV.pdf'), 'the record at Send names the file');
}));

test('a file the page took, its box gone, is still the CV in the form', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  at('the chip');
  const {page, cdp} = await withKit(t, recorded('upload-buttons-replaced-by-chip-1'));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#resume-field [data-act=attach]').click()]);
  await chooser.setFiles({name: 'Ada_CV.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-')});
  await page.evaluate(() => { (window.__jobadabraAttached ||= new Set()).add('Ada_CV.pdf'); });   // as the fill's own attach notes it (page/upload.js)
  assert.deepEqual(await documents(cdp), [['cv', 'Ada_CV.pdf']]);
}));

// Why (23 Dec 2026, the owner's own send): after a bot check they chose the last dropdowns themselves; the menu keeps the choice beside its empty search box, and the review read nothing there.
const PICKED = `<!doctype html><title>Apply</title><form>
<label for="country">Country</label><div class="select__control"><div class="select__value-container"><div class="select__single-value">Switzerland</div><input id="country" role="combobox" aria-expanded="false" required></div><input type="hidden" name="country" value="ch"></div>
<label for="places">Places</label><div class="select__control"><div class="select__value-container"><div class="select__multi-value"><div class="select__multi-value__label">Geneva</div></div><div class="select__multi-value"><div class="select__multi-value__label">Zurich</div></div><input id="places" role="combobox" required></div></div>
<label for="none">Level</label><div class="select__control"><div class="select__value-container"><div class="select__placeholder">Select…</div><input id="none" role="combobox" required></div></div></form>`;

test('a choice the person made in a drawn menu is read from what the menu shows; an empty menu reads as nothing chosen there', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close());
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(PICKED);
  at('reading the menus');
  const rows = await readAnswers(await page.context().newCDPSession(page));
  assert.deepEqual(rows.map(row => [row.label, row.readable ? row.value : null]), [['Country', 'Switzerland'], ['Places', 'Geneva · Zurich'], ['Level', null]]);
  assert.equal(rows[2].shape, 'menu-input', 'what kind of field could not be read, never what is in it');
}));
