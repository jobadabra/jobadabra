// Guard: safety — an application must never be sent without its CV: what the field shows after our file went in decides whether it is in (page/read-back.js), and the check before
// Full automation's Submit (background-submit.js) lets nothing else through. Why (20 Dec 2026, coordinator 27): "CV_Ada.pdf is larger than 2 MB" beside an emptied field read as the CV attached.
// The meaning of words that carry no mark of an error is the form judge's: desktop/test/unit/main/form-judge-file.test.js. The real browser: desktop/integration/extension/refused-file-never-sent.test.mjs.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {submissionPage} from '../../extension/background-submit.js';
import {accountSketch} from '../../extension/account-fill.js';

const JSDOM = await loadJsdom();
const NAME = 'CV_Ada_Example.pdf';
const CV = {name: NAME, type: 'application/pdf', data: Buffer.from('%PDF made up').toString('base64')};
const TOO_LARGE = 'The file is too large. Maximum size: 2 MB.';

/** One made-up form whose only open question is the CV; `react(input, beside)` is what the page does with the file. -> what the app makes of it. */
async function attach(react, {accept = '', required = true, hidden = false, later = null, label = 'Resume *'} = {}) {
  const window = openPage(JSDOM, `<form><label for="n">Name *</label><input id="n" required value="Ada"><div class="field"><label for="cv">${label}</label><input id="cv" type="file" accept="${accept}"${required ? ' required' : ''}${hidden ? ' style="display:none"' : ''}><p id="beside"></p></div><button type="submit">Send application</button></form>`, {url: 'https://jobs.example.test/apply'});
  try {
    const {document} = window, input = document.getElementById('cv'), button = document.querySelector('button');
    window.DataTransfer = class { constructor() { this.files = []; this.items = {add: file => this.files.push(file)}; } };
    Object.defineProperty(window, 'crypto', {value: webcrypto});
    window.TextEncoder = TextEncoder;
    let files = [], invalid = '';   // jsdom takes only a real FileList and judges "required" by it: ours stand in
    Object.defineProperty(input, 'files', {configurable: true, get: () => files, set: list => { files = list; }});
    Object.defineProperty(input, 'validity', {get: () => ({valid: !invalid && (!required || files.length > 0), customError: !!invalid})});
    input.setCustomValidity = text => { invalid = text; };
    document.elementFromPoint = () => button;
    input.addEventListener('change', () => react(input, document.getElementById('beside')));
    await window.__jobadabraUpload.fill({resume: CV});
    const inspect = () => window.eval(`(${submissionPage})`)('inspect', {control: 'Send application', mode: 'auto'});
    const gate = await inspect();
    const sketch = JSON.parse(JSON.stringify(window.eval(`(${accountSketch})()`)));
    let sealLater = '';
    if (later) { later(document.getElementById('beside')); sealLater = (await inspect()).seal; }
    return {sealLater, state: window.__jobadabraReadBack.fileState(input), passes: gate.requiredComplete && gate.safe, why: gate.fileWhy, seal: gate.seal, row: sketch.controls.find(item => item.type === 'file')};
  } finally { window.close(); }
}
const empties = input => { input.files = []; };

const REFUSED = {
  'the page empties the field and says nothing': empties,
  'the page empties the field and its error names the file': (input, beside) => { empties(input); beside.setAttribute('role', 'alert'); beside.textContent = `${NAME} is larger than 2 MB.`; },
  'the error the field points to names the file': (input, beside) => { empties(input); input.setAttribute('aria-errormessage', 'beside'); beside.textContent = `${NAME} is larger than 2 MB.`; },
  'the page keeps the file and marks the field invalid': (input, beside) => { input.setAttribute('aria-invalid', 'true'); beside.textContent = TOO_LARGE; },
  'the page keeps the file and the browser holds the field invalid': input => input.setCustomValidity('too large'),
};
for (const [name, react] of Object.entries(REFUSED)) for (const required of [true, false]) {
  test(`${name}${required ? '' : ', on a field with only a star'}: the CV is not in and nothing is sent`, {skip: !JSDOM}, async () => {
    const got = await attach(react, {required});
    assert.notEqual(got.state, 'committed');
    assert.equal(got.passes, false);
  });
}

test('the person replaces our file in the same field: the file it holds now is the one judged, not the one we attached', {skip: !JSDOM}, async () => {
  const now = input => { input.accept = '.doc,.docx'; }, swap = input => { now(input); input.files = [{name: 'My_CV.docx', type: ''}]; };   // the page tells which types it takes only after our PDF went in
  assert.equal((await attach(now)).state, 'unknown');
  const own = await attach(swap);
  assert.deepEqual([own.state, own.why], ['committed', '']);
  assert.equal((await attach(input => { swap(input); input.setAttribute('aria-invalid', 'true'); })).state, 'unknown');
});

test('a page\'s only upload field takes the CV whatever it is called: sent when the page keeps it, stopped when it does not', {skip: !JSDOM}, async () => {
  const label = 'Additional documents (optional)';
  assert.equal((await attach(() => {}, {label, required: false})).passes, true);
  assert.equal((await attach(empties, {label, required: false})).passes, false);
});

test('a file of a type the field does not take is not in', {skip: !JSDOM}, async () => {
  for (const accept of ['.doc,.docx', 'application/msword', 'image/*']) assert.equal((await attach(() => {}, {accept})).passes, false, accept);
  for (const accept of ['', '.pdf', '.PDF, .docx', 'application/pdf', 'application/*', '*/*', 'pdf']) assert.equal((await attach(() => {}, {accept})).passes, true, accept || 'no list');
});

test('words that appear beside the field without any mark of an error go to the form judge, as the page wrote them', {skip: !JSDOM}, async () => {
  for (const react of [(input, beside) => { beside.textContent = TOO_LARGE; }, (input, beside) => { empties(input); beside.innerHTML = `<span>${NAME}</span> <span>${TOO_LARGE}</span>`; }]) {
    const got = await attach(react);
    assert.equal(got.row.beside, TOO_LARGE);
  }
});

test('an error that shows after the form was judged changes the seal', {skip: !JSDOM}, async () => {
  const late = await attach(() => {}, {later: beside => { beside.textContent = TOO_LARGE; }});
  assert.notEqual(late.seal, late.sealLater);
  const quiet = await attach(() => {}, {later: () => {}});
  assert.equal(quiet.seal, quiet.sealLater);
});

test('the log says why in a fixed word, never with the file\'s name', {skip: !JSDOM}, async () => {
  const why = async (react, options) => (await attach(react, options)).why;
  assert.deepEqual([await why(empties), await why(REFUSED['the page keeps the file and marks the field invalid']), await why(() => {}, {accept: '.doc'}), await why(() => {}, {hidden: true}), await why(() => {})],
    ['emptied', 'marked_invalid', 'wrong_type', 'shows_nothing', '']);
});

test('a file the person chose by hand is held to the same: refused by the page, it is not in', {skip: !JSDOM}, async () => {
  const unmark = input => { delete input.dataset.jobadabraInputFile; delete input.closest('.field').dataset.jobadabraFile; };   // theirs carries no mark of ours
  for (const required of [true, false]) {
    const theirs = await attach((input, beside) => { unmark(input); REFUSED['the page keeps the file and marks the field invalid'](input, beside); }, {required});
    assert.equal(theirs.passes, false, required ? 'required' : 'only a star');
  }
  assert.equal((await attach((input, beside) => { unmark(input); beside.textContent = TOO_LARGE; })).row.beside, TOO_LARGE);
  assert.equal((await attach(input => { unmark(input); input.accept = '.doc,.docx'; })).passes, true, 'their own choice of type stands: the page is the one to refuse it');
});

test('an accepted CV passes, kept in its field or shown as a chip, and leaves the judge nothing to ask', {skip: !JSDOM}, async () => {
  const chip = (input, beside) => { beside.innerHTML = `<span>${NAME}</span> <span>3.2 MB</span> <button type="button">Remove</button>`; };
  const ACCEPTED = {kept: [() => {}, {}], 'kept in a hidden field, shown as a chip': [chip, {hidden: true}], 'taken out of the field, shown as a chip': [(input, beside) => { empties(input); chip(input, beside); }, {required: false}]};
  for (const [name, [react, options]] of Object.entries(ACCEPTED)) {
    const got = await attach(react, options);
    assert.deepEqual([got.state, got.passes, got.row?.beside], ['committed', true, undefined], name);
  }
});

test('a hidden field that holds the file while the page shows nothing of it is not proof enough to send', {skip: !JSDOM}, async () => {
  assert.equal((await attach(() => {}, {hidden: true})).passes, false);
});
