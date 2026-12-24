/* global window, document */
// What the page asks and whether it is given, as the form judge's sketch (extension/account-fill.js accountSketch) and the check before an automatic send (extension/background-submit.js requiredComplete)
// read it, both through extension/page/asked-fields.js. Why (13 Dec 2026, measured in the practice app): an answered "No" and an unanswered Yes/No pair gave the judge the same sketch, and an upload field
// that drops its input once the file is in left the list, so finished forms went back to the person at confidence 0.6-0.85; and the send check called the unanswered pair and an unticked "… *" consent complete.
// Real Chrome on the recorded pages' own HTML; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {functionSource} from '../../e2e/ladder-capture.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {submissionPage} from '../../../extension/background-submit.js';
import {accountSketch as kept} from '../../lib/account-judge.js';
import {judgedSketch} from '../../lib/form-judge.js';

const CV = {data: Buffer.from('%PDF cv').toString('base64'), name: 'cv.pdf', type: 'application/pdf'};
const SUBMIT = '<button type="submit">Submit application</button>';
const recorded = name => fs.readFileSync(new URL(`../../e2e/recorded/${name}/form.html`, import.meta.url), 'utf8');
const YES_NO = recorded('yes-no-pair-counted-once-1'), TWO_SLOTS = recorded('cv-to-required-slot-1'), UPLOAD_GROUP = recorded('upload-widget-counted-once-1').replace('}, 6000)', '}, 50)');
const withField = (html, field) => html.replace(SUBMIT, `<div class="field">${field}</div>${SUBMIT}`);
const CONSENT = ticked => `<input id="gdpr" type="checkbox"${ticked ? ' checked' : ''}><label for="gdpr">I have read and accept the privacy policy *</label>`;
const QUESTION = 'Are you allowed to work in Switzerland without a visa?';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** The page after `press` (the person's own click, before the extension's Submit guard is on the page), its text boxes typed in, the CV attached by the extension's own upload step, then `act`. -> {sketch, proof, row(label)}. */
async function filled(html, {press = '', act = async () => {}} = {}) {
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));   // an https address, as a real form: the check's digest needs a secure page
  await page.goto('https://jobs.example.com/apply');
  if (press) await page.click(press);
  for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  for (const [selector, value] of [['#first, #first_name', 'Test'], ['#email', 'test.candidate@example.com']]) if (await page.locator(selector).count()) await page.fill(selector, value);
  await page.evaluate(file => window.__jobadabraUpload.fill({resume: file}), CV);
  await page.waitForTimeout(150);   // the upload group draws its file's chip 50 ms after the attach
  await act(page);
  const sketch = await page.evaluate(functionSource('account-fill.js', 'export function accountSketch'));
  const proof = await page.evaluate(`(${submissionPage})('inspect', {control: 'Submit application'})`);
  await page.close();
  return {sketch, proof, row: label => sketch.controls.filter(item => item.label === label).map(item => [item.required, item.state])};
}

test('a Yes/No question drawn as two buttons: "Yes" and "No" read as given, no press reads as empty, and only the unanswered one is incomplete', async () => {
  const press = option => ({press: `button[data-option=${option}]`});
  const yes = await filled(YES_NO, press('yes')), no = await filled(YES_NO, press('no')), none = await filled(YES_NO);
  assert.deepEqual(yes.row(QUESTION), [[true, 'filled']]);
  assert.deepEqual(no.row(QUESTION), [[true, 'filled']], 'a "No" leaves the hidden checkbox unticked: it is an answer all the same');
  assert.deepEqual(none.row(QUESTION), [[true, 'empty']]);
  assert.deepEqual([yes, no, none].map(one => one.proof.requiredComplete), [true, true, false]);
});

test('an upload field that drops its input once the CV is in stays in the list, as given; the optional one beside it keeps its own name', async () => {
  const done = await filled(UPLOAD_GROUP);
  assert.deepEqual(done.row('Resume/CV'), [[true, 'filled']]);
  assert.deepEqual(done.row('Cover Letter'), [[false, 'empty']]);
  assert.equal(done.proof.requiredComplete, true, 'the optional cover letter never holds a finished form');
  const failed = await filled(UPLOAD_GROUP.replace("' + name + '", 'The upload failed.'));
  assert.deepEqual(failed.row('Resume/CV'), [[true, '']], 'the field no longer shows our file: its state is not known, never "filled"');
});

test('an upload box with no label of its own is called by its field\'s words, never left nameless', async () => {
  const {sketch} = await filled(TWO_SLOTS);
  assert.match(sketch.controls[0].label, /^Autofill from resume/);
  assert.deepEqual([sketch.controls[0].required, sketch.controls[0].state], [false, 'empty']);
});

test('a consent marked only by the "*" in its label is incomplete until it is ticked', async () => {
  assert.equal((await filled(withField(TWO_SLOTS, CONSENT(false)))).proof.requiredComplete, false);
  assert.equal((await filled(withField(TWO_SLOTS, CONSENT(true)))).proof.requiredComplete, true);
});

test('a starred question is incomplete while empty whatever its shape, complete once given', async () => {
  const radios = on => `<fieldset><legend>Notice period *</legend><label><input type="radio" name="np" value="1"${on ? ' checked' : ''}> One month</label><label><input type="radio" name="np" value="3"> Three months</label></fieldset>`;
  const several = on => `<fieldset><legend>Languages *</legend><label><input type="checkbox" name="lang"${on ? ' checked' : ''}> French</label><label><input type="checkbox" name="lang"> German</label></fieldset>`;
  const box = value => `<label for="city">City *</label><input id="city" value="${value}">`;
  for (const [name, empty, given] of [['radios', radios(false), radios(true)], ['checkboxes, one is enough', several(false), several(true)], ['text box', box(''), box('Geneva')]]) {
    assert.equal((await filled(withField(TWO_SLOTS, empty))).proof.requiredComplete, false, `${name}: empty`);
    assert.equal((await filled(withField(TWO_SLOTS, given))).proof.requiredComplete, true, `${name}: given`);
  }
});

test('the check never holds a finished form: an unmarked question, a newsletter box, an unpressed unmarked pair, a "fields marked with *" legend', async () => {
  for (const [name, field] of [
    ['an empty box with no mark', '<label for="web">Website</label><input id="web">'],
    ['an unticked newsletter', '<input id="news" type="checkbox"><label for="news">Send me job alerts</label>'],
    ['an unpressed pair with no mark', '<label class="title">Open to relocation?</label><div><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button></div>'],
    ['a class that says it is NOT required', '<label class="title not-required" for="nick">Nickname</label><input id="nick" class="not-required">'],
    ['a legend about the star', '<div class="form-label">Fields marked with * are required</div><label for="web">Website</label><input id="web">'],
    ['a starred field the page hides', '<div style="display:none"><label for="visa">Visa type *</label><input id="visa"></div>'],
  ]) assert.equal((await filled(withField(TWO_SLOTS, field))).proof.requiredComplete, true, name);
  assert.equal((await filled(TWO_SLOTS)).proof.requiredComplete, true, 'the plain finished form');
});

test('without the page reader nothing is called complete: the check only ever stops more', async () => {
  const gone = await filled(TWO_SLOTS, {act: page => page.evaluate(() => { delete window.__jobadabraAsked; })});
  assert.equal(gone.proof.requiredComplete, false);
  assert.equal(gone.sketch.controls.length, 4, 'the sketch is still read');
});

// Why (A145, 21 Dec 2026, live): a required search-and-pick box stood empty while the app offered Send. Its question's <label for> points at no control and the star is drawn by the page's CSS, so no reader saw it as required.
const SEARCH_BOX = star => `<!doctype html><title>Apply</title><style>.req::after{content:"${star}"}</style><form>
<label for="first">First name *</label><input id="first" required>
<div class="entry"><label class="heading req" for="gone">How did you hear about us?</label><div class="box"><input role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Start typing..."><button type="button">v</button></div></div>
<div class="entry"><label class="heading" for="gone-2">Anything else to add?</label><div class="box"><input role="combobox" aria-expanded="false" placeholder="Pick one..."><button type="button">v</button></div></div>
${SUBMIT}</form>`;

test('a required search box whose label is not tied to it keeps the form open; an optional one does not', async () => {
  const marked = await filled(SEARCH_BOX(' *')), plain = await filled(SEARCH_BOX(''));
  assert.deepEqual(marked.row('How did you hear about us?'), [[true, 'empty']]);
  assert.deepEqual(marked.row('Anything else to add?'), [[false, 'empty']]);
  assert.equal(marked.proof.requiredComplete, false, 'the check before Send refuses it');
  assert.equal(plain.proof.requiredComplete, true, 'no star: an empty box does not block');
});

// A147: a letter typed in a required search box, its list open and nothing picked, is no answer.
test('text typed over an open list is not an answer to a required search box', async () => {
  const typed = await filled(SEARCH_BOX(' *'), {act: async page => { await page.evaluate(() => { const box = document.querySelector('[role=combobox]'); box.value = 'c'; box.setAttribute('aria-expanded', 'true'); }); }});
  assert.equal(typed.proof.requiredComplete, false);
});

// A176: once the live view is closed the hold on the person's field ends and the page is judged as it stands: text they typed in a search box and never picked is no answer, list open or closed.
test('unpicked text in a required search box stays one question left after the live view is closed', async () => {
  const {leaveField} = await import('../../lib/leave-field.js');
  const form = `<!doctype html><title>Apply</title><form><label for="first">First name *</label><input id="first" required><label for="src">City *</label><input id="src" role="combobox" aria-autocomplete="list" aria-expanded="false" required>${SUBMIT}</form>`;
  for (const listOpen of ['false', 'true']) {
    let left = null;
    const judged = await filled(form, {act: async page => {
      await page.evaluate(open => { const box = document.querySelector('#src'); box.value = 'zzq'; box.setAttribute('aria-expanded', open); box.focus(); box.dataset.jobadabraHand = ''; }, listOpen);
      await leaveField([await page.context().newCDPSession(page)]);
      left = await page.evaluate(() => [window.__jobadabraAsked.open(), document.querySelector('#src').value, document.activeElement.id, document.querySelector('#src').dataset.jobadabraHand === undefined]);
    }});
    assert.deepEqual(left, [['City'], 'zzq', 'src', true], `list open ${listOpen}: one question left, their text and cursor kept, the hold over`);
    assert.equal(judged.proof.requiredComplete, false, `list open ${listOpen}: nothing is sent`);
  }
});

// The other side (A176, the owner's Nebius case): the same box with a picked value, the live view closed: nothing is left, so it goes on.
test('a required search box with a picked value goes on after the live view is closed', async () => {
  const {leaveField} = await import('../../lib/leave-field.js');
  const box = '<input id="src" role="combobox" aria-autocomplete="list" aria-expanded="false">';
  const shapes = {
    'the choice drawn beside the box': `<div class="select__container"><label for="src">City *</label><div class="select__value-container">PICK${box}</div></div>`,
    'the choice kept in a labelled hidden input': `<div><label for="src">City *</label>${box}<label for="kept">City</label><input type="hidden" id="kept" value="PICK"></div>`,
  };
  for (const [name, html] of Object.entries(shapes)) {
    const chosen = name.startsWith('the choice drawn') ? '<div class="select__single-value">Zurich</div>' : 'Zurich';
    let left = null;
    const judged = await filled(`<!doctype html><title>Apply</title><form><label for="first">First name *</label><input id="first" required>${html.replace('PICK', chosen)}${SUBMIT}</form>`, {act: async page => {
      await page.evaluate(() => { const el = document.querySelector('#src'); el.focus(); el.dataset.jobadabraHand = ''; });
      await leaveField([await page.context().newCDPSession(page)]);
      left = await page.evaluate(() => window.__jobadabraAsked.open());
    }});
    assert.deepEqual(left, [], `${name}: nothing left`);
    assert.equal(judged.proof.requiredComplete, true, `${name}: complete, so it goes on`);
  }
});

// Why (24 Dec 2026, A314, seen live): with "Yes, I would need sponsorship" chosen, the judge named the option not chosen, "No, I already have the right to work there", as still missing: each option
// stood in its list alone, unticked, with no word of its question. The form was complete and got no Send.
const VISA = 'Will you need visa sponsorship to work in the country where this role is based?', NO_NEED = 'No, I already have the right to work there', NEED = 'Yes, I would need sponsorship';
const RADIOS = `<fieldset><label>${VISA} *</label><div><input type="radio" id="v1" name="visa-q"><label for="v1">${NO_NEED}</label></div>
<div><input type="radio" id="v2" name="visa-q"><label for="v2">${NEED}</label></div></fieldset>`;
test('a question answered by one of its options is one line for the judge, with its question; unanswered, every option is still listed', async () => {
  const options = sketch => judgedSketch(kept(sketch)).controls.filter(item => item.type === 'radio').map(item => [item.label, item.state, item.of, item.answered === true]);
  const answered = await filled(withField(YES_NO, RADIOS), {press: 'button[data-option=yes]', act: page => page.check('#v2')});
  assert.deepEqual(options(answered.sketch), [[NEED, 'checked', VISA, true]], 'the option not chosen is no open control');
  const open = await filled(withField(YES_NO, RADIOS), {press: 'button[data-option=yes]'});
  assert.deepEqual(options(open.sketch), [[NO_NEED, 'unchecked', VISA, false], [NEED, 'unchecked', VISA, false]], 'nothing chosen: both stay, named by their question');
  assert.equal(answered.sketch.controls.length, open.sketch.controls.length, 'the page\'s own list keeps every control: the fill check numbers them');
});
