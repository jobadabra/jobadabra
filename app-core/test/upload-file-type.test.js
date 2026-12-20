// Guard: safety — a file goes only into a field that takes its type (extension/page/upload.js fitting, page/read-back.js takes). Why (20 Dec 2026, coordinator 27): our PDF in a field for Word files only
// was refused by the page at best. The Word document the CV was drawn from goes in when there is one; else the field stays empty, and the check before Submit (background-submit.js) holds the form.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {submissionPage} from '../../extension/background-submit.js';

const JSDOM = await loadJsdom();
const b64 = text => Buffer.from(text).toString('base64');
const CV = {name: 'CV_Ada_Example.pdf', type: 'application/pdf', data: b64('the kit CV')};
const WORD = {name: 'CV_Ada_Example.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: b64('the Word CV')};
const field = (id, label, accept, required = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="file" accept="${accept}" ${required}></div>`;

/** Fills one made-up form twice, as the app's later passes do (`later`: what the second pass has; `between`: what the page or the person does before it). -> {names: what each file field holds, whys, inspect(mode): the check before Submit}. */
async function filled(t, fields, files, later = files, between = () => {}) {
  const window = openPage(JSDOM, `<form><label for="n">Name *</label><input id="n" required value="Ada">${fields}<button type="submit">Send application</button></form>`);
  t.after(() => window.close());
  const {document} = window, changes = [];
  window.DataTransfer = class { constructor() { this.files = []; this.items = {add: file => this.files.push(file)}; } };
  Object.defineProperty(window.HTMLInputElement.prototype, 'files', {configurable: true, get() { return this._files || []; }, set(list) { this._files = list; changes.push(this.id); }});
  Object.defineProperty(window, 'crypto', {value: webcrypto});
  window.TextEncoder = TextEncoder;
  document.elementFromPoint = () => document.querySelector('button');
  const results = await window.__jobadabraUpload.fill(files);
  between(document);
  await window.__jobadabraUpload.fill(later);
  return {names: Object.fromEntries([...document.querySelectorAll('input[type=file]')].map(el => [el.id, el.files[0]?.name || ''])), changes, oks: [...results].map(item => item.ok),
    inspect: mode => window.eval(`(${submissionPage})`)('inspect', {control: 'Send application', mode})};
}

for (const accept of ['.doc,.docx', 'application/msword', 'image/*']) test(`a field that takes only ${accept}: our PDF is not attached, nothing is sent, and the hold names the file`, {skip: !JSDOM}, async t => {
  const page = await filled(t, field('cv', 'Upload your CV', accept), {resume: CV});
  assert.deepEqual([page.names, page.changes, page.oks], [{cv: ''}, [], [undefined]], 'the page never saw a file, and no upload recipe is blamed');
  const auto = await page.inspect('auto');
  assert.deepEqual([auto.safe, [...auto.held], auto.fileWhy], [false, ['file_not_in'], 'wrong_type']);
  const background = await page.inspect('fill');
  assert.deepEqual([background.safe, [...background.held]], [true, ['file_not_in']], 'Background never presses Submit: named for the row, nothing else changes');
});

test('the Word document goes into a field for Word files, once; a field that takes the PDF gets the PDF', {skip: !JSDOM}, async t => {
  const word = await filled(t, field('cv', 'Upload your CV', '.doc,.docx'), {resume: {...CV, word: WORD}});
  assert.deepEqual([word.names, word.changes], [{cv: WORD.name}, ['cv']]);
  assert.equal((await word.inspect('auto')).safe, true);
  for (const accept of ['', '.pdf,.docx', 'application/pdf']) assert.equal((await filled(t, field('cv', 'Upload your CV', accept), {resume: {...CV, word: WORD}})).names.cv, CV.name, accept || 'no list');
});

test('a letter of a type its field does not take stays out, and the CV still goes in', {skip: !JSDOM}, async t => {
  const page = await filled(t, field('cv', 'Upload your CV', '.pdf') + field('letter', 'Cover letter', '.docx'), {resume: CV, coverLetter: {...CV, name: 'letter.pdf'}});
  assert.deepEqual(page.names, {cv: CV.name, letter: ''});
  const auto = await page.inspect('auto');
  assert.deepEqual([auto.safe, [...auto.held], auto.fileWhy], [false, ['file_not_in'], 'wrong_type'], 'a letter we had and could not give is never left out of a send silently');
});

test('the CV went in through another field: the one that does not take it holds nothing', {skip: !JSDOM}, async t => {
  const page = await filled(t, field('cv', 'Upload your CV', '.docx') + field('cv2', 'Resume', '.pdf'), {resume: CV});
  assert.deepEqual(page.names, {cv: '', cv2: CV.name});
  for (const mode of ['auto', 'fill']) assert.deepEqual([(await page.inspect(mode)).safe, [...(await page.inspect(mode)).held]], [true, []], mode);
});

test('Background names only a file we had and did not attach, never an optional field we had nothing for', {skip: !JSDOM}, async t => {
  const page = await filled(t, field('cv', 'Upload your CV', '') + field('letter', 'Cover letter', ''), {});
  assert.deepEqual([...(await page.inspect('fill')).held], []);
});

test('a file the person chose that this field does not take: neither it nor the kit\'s file goes in, here or in another CV field', {skip: !JSDOM}, async t => {
  const own = [{slot: 'cv', label: 'Upload your CV', name: 'my-cv.pdf', type: 'application/pdf', data: b64('theirs')}];
  const page = await filled(t, field('cv', 'Upload your CV', '.docx') + field('cv2', 'Resume', ''), {resume: {...CV, word: WORD}, own});
  assert.deepEqual(page.names, {cv: '', cv2: ''});
  assert.equal((await page.inspect('auto')).safe, false);
  assert.deepEqual([...(await page.inspect('fill')).held], [], 'their own file has its own row (fileLeft)');
});

test('a type the browser knows counts beside the name\'s ending', {skip: !JSDOM}, async t => {
  const own = [{slot: 'photo', label: 'Photo', name: 'me.png', type: 'image/png', data: b64('a picture')}];
  assert.equal((await filled(t, field('cv', 'Upload your CV', '') + field('photo', 'Photo', 'image/*'), {resume: CV, own})).names.photo, 'me.png');
});

// Codex on #5009: a tailored CV is a PDF only, and the general Word CV an earlier pass put in stayed and could be sent in its place.
const TAILORED = {name: 'CV_Ada_Tailored.pdf', type: 'application/pdf', data: b64('the tailored CV')}, WORD_FIELD = field('cv', 'Upload your CV', '.doc,.docx');
const chip = document => { const input = document.getElementById('cv'); input._files = []; input.insertAdjacentHTML('afterend', `<span>${WORD.name}</span>`); };   // a page that takes the file out of its field and draws its name
for (const [name, between] of [['the field holds it', () => {}], ['the page took it and shows its name', chip]]) test(`a newer CV this field does not take: our older one comes out and nothing is sent (${name})`, {skip: !JSDOM}, async t => {
  const page = await filled(t, WORD_FIELD, {resume: {...CV, word: WORD}}, {resume: TAILORED}, between);
  assert.deepEqual(page.names, {cv: ''});
  const auto = await page.inspect('auto');
  assert.deepEqual([auto.safe, [...auto.held]], [false, ['file_not_in']]);
});

test('a file the person put into that field by hand stays, and holds nothing', {skip: !JSDOM}, async t => {
  const page = await filled(t, WORD_FIELD, {resume: TAILORED}, {resume: TAILORED}, document => { document.getElementById('cv')._files = [{name: 'mine.docx', type: WORD.type, size: 3}]; });
  assert.deepEqual(page.names, {cv: 'mine.docx'});
  assert.deepEqual([...(await page.inspect('fill')).held], []);
});
