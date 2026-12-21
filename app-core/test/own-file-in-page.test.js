// Guard: safety — on a refilled form the file the person chose goes back into its own slot, and the kit's file never takes its place (extension/page/upload.js placesOf).
// The app's side, no send while the file is not in the form: desktop/test/guards/safety/own-file-kept.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {handoffOf} from '../../desktop/ready-fill/live.mjs';

const b64 = text => Buffer.from(text).toString('base64');
const KIT = {name: 'CV_Ada_Example.pdf', type: 'application/pdf', data: b64('the kit CV')};
const CV_SLOT = {slot: 'cv', label: 'Upload your CV'};
const PAGE = '<form><div class="field"><label>Upload your CV <input type="file" id="cv"></label></div><div class="field"><label>Cover letter <input type="file" id="letter"></label></div><div class="field"><label>Certificates <input type="file" id="other"></label></div><button>Send</button></form>';
async function filled(t, own, html = PAGE) {
  const JSDOM = await loadJsdom();
  if (!JSDOM) { t.skip('jsdom is not installed here'); return null; }
  const window = openPage(JSDOM, html);
  window.DataTransfer = class { constructor() { this.files = []; this.items = {add: file => this.files.push(file)}; } };
  Object.defineProperty(window.HTMLInputElement.prototype, 'files', {configurable: true, get() { return this._files || []; }, set(files) { this._files = files; }});
  const fill = () => window.__jobadabraUpload.fill({resume: KIT, coverLetter: {...KIT, name: 'letter.pdf'}, own});
  const results = await fill(); await fill();   // a second pass changes nothing
  return {results, window, names: Object.fromEntries([...window.document.querySelectorAll('input[type=file]')].map(el => [el.id, el.files[0]?.name || '']))};
}
// A file's text as the page reads it (jsdom's FileReader).
const textOf = (window, file) => new Promise(done => { const reader = new window.FileReader(); reader.onload = () => done(reader.result); reader.readAsText(file); });
const OWN = {...CV_SLOT, name: 'my-best-cv.pdf', type: 'application/pdf', data: b64('the CV Ada chose')};

test('a refill gives the chosen file to its own slot and the kit\'s files to the others', async t => {
  const page = await filled(t, [OWN, {...OWN, slot: 'other', label: 'Certificates', name: 'diploma.pdf'}]);
  if (!page) return;
  assert.deepEqual(page.names, {cv: 'my-best-cv.pdf', letter: 'letter.pdf', other: 'diploma.pdf'});
  assert.equal(page.window.document.getElementById('cv').dataset.jobadabraInputFile, undefined, 'theirs, not marked as ours');
  assert.deepEqual((await filled(t, [])).names, {cv: KIT.name, letter: 'letter.pdf', other: ''}, 'with no chosen file nothing changes');
});

test('a chosen file with no slot here, or with no copy, leaves the slot empty: the kit\'s file never takes its place', async t => {
  const moved = await filled(t, [{...OWN, slot: 'cv-old', label: 'Your CV (PDF)'}]);
  if (!moved) return;
  assert.deepEqual(moved.names, {cv: '', letter: 'letter.pdf', other: ''});
  assert.deepEqual((await filled(t, [{...OWN, data: ''}])).names, {cv: '', letter: 'letter.pdf', other: ''});
});

test('a slot with no id gets the file back by its title, and the page as the app reads it names that slot with the file in it', async t => {
  const page = await filled(t, [{...OWN, slot: 'cv-1', label: 'Upload your CV'}], PAGE.replace(' id="cv"', ''));
  if (!page) return;
  const cdp = {send: async (method, {expression} = {}) => (method === 'Runtime.evaluate' ? {result: {value: JSON.parse(JSON.stringify(page.window.eval(expression)))}} : {cookies: []})};
  const {files} = (await handoffOf(cdp)).snapshot;
  assert.deepEqual(files.filter(each => each.label === 'Upload your CV'), [{slot: '', label: 'Upload your CV', name: 'my-best-cv.pdf', size: 16}]);
});

// Issue #5013: the kit's CV and the person's own file can share a name and a size; only their bytes tell them apart.
test('a chosen file with the kit CV\'s name and size but other bytes replaces the kit CV the extension put in', async t => {
  const JSDOM = await loadJsdom();
  if (!JSDOM) { t.skip('jsdom is not installed here'); return; }
  const window = openPage(JSDOM, PAGE);
  window.DataTransfer = class { constructor() { this.files = []; this.items = {add: file => this.files.push(file)}; } };
  Object.defineProperty(window.HTMLInputElement.prototype, 'files', {configurable: true, get() { return this._files || []; }, set(files) { this._files = files; }});
  const twin = {...CV_SLOT, name: KIT.name, type: 'application/pdf', data: b64('Ada\'s own!')};
  assert.equal(Buffer.from(twin.data, 'base64').length, Buffer.from(KIT.data, 'base64').length, 'the same size');
  await window.__jobadabraUpload.fill({resume: KIT});
  await window.__jobadabraUpload.fill({resume: KIT, own: [twin]});
  const held = window.document.getElementById('cv').files[0];
  assert.equal(await textOf(window, held), 'Ada\'s own!');
  await window.__jobadabraUpload.fill({resume: KIT, own: [twin]});
  assert.equal(window.document.getElementById('cv').files[0], held, 'a second pass leaves the person\'s file as it is');
});

// Why (20 Dec 2026, ae on #5008, coordinator 27): a field the person emptied got our CV back from the refill.
test('a field the person emptied gets no file, not the kit\'s either', async t => {
  const page = await filled(t, [{...CV_SLOT, name: '', type: '', data: '', cleared: true}]);
  if (!page) return;
  assert.deepEqual(page.names, {cv: '', letter: 'letter.pdf', other: ''});
  assert.equal(page.results.find(each => each.meaning === 'resume')?.why, 'the person emptied this field');
});
