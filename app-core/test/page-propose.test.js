// The session page's rows get their proposed answers from the fill (extension/page/propose.js): a field the fill left empty carries
// what it proposed (a value the form did not take) or the contact detail it asks for; "Use" in the app fills one field through the
// extension's own fill. Coop's form (8 Oct 2026) in miniature.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadJsdom, openPage, PAGE_SCRIPTS } from './helpers/page.js';
import { PAGE_FILES } from '../../extension/page-files.js';
import { readPanel } from './helpers/panel.js';

const JSDOM = await loadJsdom();
const skip = JSDOM ? false : 'jsdom is not installed here (run npm install in app-core/)';
const FORM = `<form>
  <label for="sal">Formule d'appel *</label><select id="sal" required><option value=""></option><option>Madame</option><option>Monsieur</option></select>
  <label for="tel">Numéro de téléphone *</label><input id="tel" type="tel" required>
  <label for="rue">Rue et numéro *</label><input id="rue" type="text" required>
  <label for="a">A</label><input id="a"><label for="b">B</label><input id="b"></form>`;

test('a field left empty is marked with the answer the form did not take, or the detail it asks for; Use fills it', { skip }, async () => {
  const window = openPage(JSDOM, FORM, { url: 'https://career2.successfactors.eu/careers?company=Coop' });
  await window.__jobadabraExtensionFill([{ field: 'sal', value: 'Sir', source: 'kit' }], {}, null, '', false);
  const $ = (id) => window.document.getElementById(id);
  assert.equal($('sal').value, '');                                   // "Sir" is not an option: the form did not take it
  assert.equal($('sal').dataset.jobadabraSuggested, 'Sir');
  assert.deepEqual(JSON.parse($('sal').dataset.jobadabraOptions), ['Madame', 'Monsieur']);   // the form's choices: the app picks one by meaning
  // A menu opened by your click with no matching choice: no word is left in its box, and the choices it showed go to the app.
  const box = window.document.createElement('input');
  window.document.body.append(box);
  box.value = 'Monsieur';
  window.__jobadabraMenuMissed(box, ['Madam', 'Sir']);
  assert.equal(box.value, '');
  assert.deepEqual(JSON.parse(box.dataset.jobadabraOptions), ['Madam', 'Sir']);
  assert.equal($('tel').dataset.jobadabraWants, 'phone');            // a detail you haven't given
  assert.equal($('rue').dataset.jobadabraWants, undefined);          // a label the extension doesn't know: the app asks Claude
  assert.deepEqual(JSON.parse(JSON.stringify(await window.__jobadabraFillOne('Rue et numéro', 'Rue du Lac 1'))), { ok: true, armed: false, translated: false });
  assert.equal($('rue').value, 'Rue du Lac 1');
});

function payForm(extra = 'type="number" step="any"') {
  return openPage(JSDOM, `<form><label for="amount">Expected pay *</label><input id="amount" ${extra} required></form>`,
    {url: 'https://careers.example.test/apply'});
}

test('Use fills the last numeric field with the amount from a formatted salary', {skip}, async () => {
  const window = payForm();
  const result = await window.__jobadabraFillOne('Expected pay', 'EUR 100,000 per year (West)');
  assert.equal(result.ok, true);
  assert.equal(window.document.getElementById('amount').value, '100000');
});

test('Use accepts plain digits and a single amount with a currency and period', {skip}, async () => {
  for (const [answer, wanted] of [['95000', '95000'], ['9e4', '9e4'], ['95 000 EUR/year gross', '95000'], ['39.50 EUR/hour', '39.50']]) {
    const window = payForm();
    assert.equal((await window.__jobadabraFillOne('Expected pay', answer)).ok, true, answer);
    assert.equal(window.document.getElementById('amount').value, wanted);
  }
});

test('formatted Use still needs exact readback and refuses ranges or an invalid amount', {skip}, async () => {
  const window = payForm('type="number" max="150000"');
  const amount = window.document.getElementById('amount');
  assert.equal((await window.__jobadabraFillOne('Expected pay', 'EUR 100,000–110,000 per year')).ok, false);
  assert.equal((await window.__jobadabraFillOne('Expected pay', '151000 EUR/year')).ok, false);
  assert.equal((await window.__jobadabraFillOne('Expected pay', 'EUR 100.000/year')).ok, false);
  assert.equal(amount.value, '', 'rejected amounts did not touch the field');
  amount.addEventListener('input', () => { amount.value = '90000'; });
  assert.equal((await window.__jobadabraFillOne('Expected pay', 'EUR 100,000 per year')).ok, false);
  assert.equal(amount.value, '90000', 'the employer kept a different value');
});

test('a digits-only input accepts the grouped amount but rejects a fraction', {skip}, async () => {
  const window = payForm('type="text" inputmode="numeric" pattern="[0-9]+"');
  const amount = window.document.getElementById('amount');
  assert.equal((await window.__jobadabraFillOne('Expected pay', '39.50 EUR/hour')).ok, false);
  assert.equal(amount.value, '');
  assert.equal((await window.__jobadabraFillOne('Expected pay', "CHF 99'000/year")).ok, true);
  assert.equal(amount.value, '99000');
});

test('a plain text control receives the original salary wording', {skip}, async () => {
  const window = payForm('type="text"');
  const salary = 'EUR 100,000 per year';
  assert.equal((await window.__jobadabraFillOne('Expected pay', salary)).ok, true);
  assert.equal(window.document.getElementById('amount').value, salary);
});

test('propose.js is loaded with the page scripts, before fill.js, as the extension injects them', () => {
  const flow = fs.readFileSync(new URL('../../extension/flow.js', import.meta.url), 'utf8');
  // The order, not the exact list: propose.js and menu-pick.js (the armed menus' pick) load before fill.js, which calls them.
  assert.match(flow, /import \{PAGE_FILES\} from '\.\/page-files\.js'/);
  for (const before of ['page/propose.js', 'page/menu-pick.js', 'page/fill-labels.js', 'page/fill-read.js', 'page/fill-menus.js', 'page/fill-checks.js', 'page/fill-marks.js', 'page/fill-plan.js', 'page/fill-report.js']) {
    assert.ok(PAGE_FILES.indexOf(before) > 0 && PAGE_FILES.indexOf(before) < PAGE_FILES.indexOf('page/fill.js'), `${before} is injected before fill.js`);
  }
  assert.deepEqual(PAGE_SCRIPTS, PAGE_FILES.map(file => `extension/${file}`), 'the tests load the page scripts the extension injects');
  const panel = readPanel();
  assert.match(fs.readFileSync(new URL('../../extension/page/review-payload.js', import.meta.url), 'utf8'), /proposals: state\.list\.filter/);   // the report moved out of review.js
  assert.match(panel, /if \(command\.fill\) \{ sendFill\(command\.fill\)/);
  assert.match(panel, /send\(\{type: 'panelFillOne', \.\.\.fill\}\)/);
  assert.match(panel, /payload\.fillResults = sentResults/);
  const worker = fs.readFileSync(new URL('../../extension/fill-flow.js', import.meta.url), 'utf8');
  assert.match(worker, /message\?\.type !== 'panelFillOne'/);
  // the one-field writer moved from fill-flow.js into fill-one.js (#4935: the held page's answer uses it too); it still injects the page scripts when they are missing
  assert.match(worker, /fillOne\(/);
  assert.match(fs.readFileSync(new URL('../../extension/fill-one.js', import.meta.url), 'utf8'), /files: PAGE_FILES/);
});

test('Use verifies the selected accessible option in a radio or pressable choice group', { skip }, async () => {
  const groups = [
    '<div id="term" role="radiogroup" aria-label="Notice period"><div role="radio" aria-label="1 month" aria-checked="false">A</div><div role="radio" aria-label="2 months" aria-checked="false">B</div></div>',
    '<label>Notice period</label><div id="term"><button type="button" aria-label="1 month" aria-pressed="false">A</button><button type="button" aria-label="2 months" aria-pressed="false">B</button></div>',
  ];
  for (const html of groups) {
    const window = openPage(JSDOM, `<form>${html}</form>`);
    const [first, second] = window.document.getElementById('term').children;
    const attr = first.getAttribute('role') ? 'aria-checked' : 'aria-pressed';
    second.addEventListener('click', () => { first.setAttribute(attr, 'false'); second.setAttribute(attr, 'true'); });
    assert.equal((await window.__jobadabraFillOne('Notice period', '2 months')).ok, true);
    assert.equal(second.getAttribute(attr), 'true');
    second.setAttribute(attr, 'false'); first.setAttribute(attr, 'true');
    assert.equal(await window.__jobadabraOneKept('Notice period', '2 months'), false);
  }
});

test('Use accepts a phone mask only when the control keeps the same number', { skip }, async () => {
  const window = openPage(JSDOM, '<form><label for="phone">Phone</label><input id="phone" type="tel" required></form>');
  const phone = window.document.getElementById('phone');
  phone.addEventListener('input', () => { phone.value = '(079) 555-01 23'; });
  assert.equal((await window.__jobadabraFillOne('Phone', '0795550123')).ok, true);
  assert.equal(await window.__jobadabraOneKept('Phone', '0795550123'), true);

  phone.value = '079 555 01 32';
  assert.equal(await window.__jobadabraOneKept('Phone', '0795550123'), false, 'digit order matters');
  phone.value = '+44 79 555 01 23';
  assert.equal(await window.__jobadabraOneKept('Phone', '+41 79 555 01 23'), false, 'country code matters');
  phone.value = '079 555 01 23 ext 4';
  assert.equal(await window.__jobadabraOneKept('Phone', '0795550123'), false, 'an added extension changes the number');

  phone.type = 'text';
  phone.value = '079 555 01 23';
  assert.equal(await window.__jobadabraOneKept('Phone', '0795550123'), false, 'ordinary text still uses text comparison');
  phone.autocomplete = 'tel-national';
  assert.equal(await window.__jobadabraOneKept('Phone', '0795550123'), true, 'autocomplete identifies a plain text phone input');
});

test('Use verifies explicit checkbox answers against checked state', { skip }, async () => {
  const window = openPage(JSDOM, '<form><label for="travel">Available for travel</label><input id="travel" type="checkbox"><label for="privacy">I agree to the privacy notice</label><input id="privacy" type="checkbox"></form>');
  const checkbox = window.document.getElementById('travel');
  for (const answer of ['checked', 'yes', 'true']) {
    checkbox.checked = false;
    assert.equal((await window.__jobadabraFillOne('Available for travel', answer)).ok, true);
    assert.equal(checkbox.checked, true);
    assert.equal(await window.__jobadabraOneKept('Available for travel', 'no'), false);
  }
  checkbox.checked = false;
  assert.equal(await window.__jobadabraOneKept('Available for travel', 'checked'), false);
  for (const answer of ['unchecked', 'no', 'false']) {
    assert.equal((await window.__jobadabraFillOne('Available for travel', answer)).ok, true);
  }
  assert.equal(await window.__jobadabraOneKept('Available for travel', 'on'), false, 'a submission value does not answer the toggle');
  checkbox.indeterminate = true;
  assert.equal(await window.__jobadabraOneKept('Available for travel', 'no'), false, 'a mixed state is not an unchecked answer');
  checkbox.addEventListener('click', event => event.preventDefault());
  assert.equal((await window.__jobadabraFillOne('Available for travel', 'yes')).ok, false, 'the employer rejected the change');
  assert.equal((await window.__jobadabraFillOne('I agree to the privacy notice', 'yes')).ok, false);
  assert.equal(window.document.getElementById('privacy').checked, false);
});

test('Use verifies native radio options by the same accessible names as the fill', { skip }, async () => {
  const window = openPage(JSDOM, `<form><fieldset><legend>Notice period</legend>
    <input id="one" type="radio" name="notice" value="1"><label for="one">1 month</label>
    <input id="two" type="radio" name="notice" value="2" aria-label="2 months">
  </fieldset></form>`);
  const one = window.document.getElementById('one'), two = window.document.getElementById('two');
  assert.equal((await window.__jobadabraFillOne('Notice period', '2 months')).ok, true);
  assert.equal(two.checked, true);
  one.checked = true;
  assert.equal(await window.__jobadabraOneKept('Notice period', '2 months'), false);
  assert.equal(await window.__jobadabraOneKept('Notice period', '1 month'), true);
});

// Why (18 Dec 2026, Codex on #4907): inputmode="numeric" only asks for a digit keyboard, and phone fields use it too; a phone answer is not a salary amount.
test('Use keeps phone handling on a text phone control with a numeric keyboard', { skip }, async () => {
  const window = openPage(JSDOM, '<form><label for="phone">Phone</label><input id="phone" type="text" inputmode="numeric" autocomplete="tel-national" required></form>');
  const phone = window.document.getElementById('phone');
  assert.equal((await window.__jobadabraFillOne('Phone', '+41 79 555 01 23')).ok, true);
  assert.equal(phone.value, '+41 79 555 01 23', 'the phone answer is filled as written, not as an amount');
  phone.value = '+41 (79) 555-01-23';
  assert.equal(await window.__jobadabraOneKept('Phone', '+41 79 555 01 23'), true, 'a mask on the same number is still acknowledged');
});

// Why (19 Dec 2026, owner on #4907: "Field declares it"): only a number control or a digits-only pattern makes a field take the plain amount; a digit keyboard alone
// declares nothing, so phones, postal codes and ids on it are written and read back as text, leading zeros included (Claude review and Codex on #4907).
test('a text field with only a digit keyboard keeps every answer as written', {skip}, async () => {
  for (const [label, answer] of [['Mobile', '+49 170 1234567'], ['Mobile', '+491701234567'], ['Mobile', '+49 170 123 456'], ['Phone', '030 123 456'],
    ['Reference number', '123-456'], ['Postal code', '01234'], ['Expected pay', 'CHF 99,000 per year']]) {
    const window = openPage(JSDOM, `<form><label for="f">${label} *</label><input id="f" type="text" inputmode="numeric" required></form>`, {url: 'https://careers.example.test/apply'});
    const field = window.document.getElementById('f');
    assert.equal((await window.__jobadabraFillOne(label, answer)).ok, true, answer);
    assert.equal(field.value, answer);
    assert.equal(await window.__jobadabraOneKept(label, answer), true, `${answer} is read back as text`);
  }
});

test('a text field reads back leading zeros as written, with or without a digits pattern', {skip}, async () => {
  for (const attrs of ['inputmode="numeric"', 'inputmode="numeric" pattern="[0-9]+"', 'pattern="\\d+"']) {
    const window = openPage(JSDOM, `<form><label for="f">Postal code *</label><input id="f" type="text" ${attrs} required></form>`, {url: 'https://careers.example.test/apply'});
    const field = window.document.getElementById('f');
    field.addEventListener('input', () => { field.value = field.value.replace(/^0+/, ''); });   // a mask that drops the leading zero
    assert.equal((await window.__jobadabraFillOne('Postal code', '01234')).ok, false, `${attrs}: a form that dropped the zero did not keep the answer`);
  }
});

test("the person's Use is a new try on a control the fill's own tries had given up", {skip}, async () => {
  const window = payForm();
  const amount = window.document.getElementById('amount');
  amount.setAttribute('data-jobadabra-tried', JSON.stringify([{k: 'pick@empty::1', ok: false}, {k: 'pick@empty::1', ok: false}, {k: 'pick@empty::1', ok: false}]));
  amount.setAttribute('data-jobadabra-gaveup', 'tries');
  assert.equal((await window.__jobadabraFillOne('Expected pay', '95000')).ok, true);
  assert.equal(amount.hasAttribute('data-jobadabra-gaveup'), false);
});
