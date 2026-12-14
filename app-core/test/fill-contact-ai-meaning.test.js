// The AI's reading of what a contact box means wins over the quick step's label pattern (owner, 27 Oct 2026, "AI reads contact boxes"; benchmark fair round,
// form 103: "Preferred First & Last Name" was typed "Tester", the pattern matched "Last Name" in the label). Contact boxes ride along in the answers call made
// anyway (extension/flow.js openQuestions); page/fill.js types the AI's answer where it disagrees with the pattern's value, in the same pass or over the box the
// quick step typed earlier; an agreeing answer changes nothing, and a box the person edited is never retyped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom();
const PROFILE = {first_name: 'Ada', last_name: 'Tester', full_name: 'Ada Tester', email: 'ada.tester@example.test'};
const FORM = `<form>
  <label for="legal-first">Legal First Name</label><input id="legal-first" name="legal-first" required>
  <label for="preferred">Preferred First &amp; Last Name</label><input id="preferred" name="preferred">
  <label for="email">Email</label><input id="email" name="email" type="email" required>
</form>`;
const ai = (field, value) => ({field, value, use: 'fill', confidence: 'high', category: 'contact', fact: 'contact', source: 'Claude (on the page)'});
const valueOf = (window, id) => window.document.getElementById(id).value;

test('the AI\'s reading wins in the same pass where it disagrees; an agreeing answer leaves the pattern\'s value', { skip: !JSDOM }, async () => {
  const window = openPage(JSDOM, FORM);
  await window.__jobadabraExtensionFill([ai('preferred', 'Ada Tester'), ai('legal-first', 'Ada'), ai('email', 'ada.tester@example.test')], PROFILE, null, '', false);
  assert.equal(valueOf(window, 'preferred'), 'Ada Tester');
  assert.equal(valueOf(window, 'legal-first'), 'Ada');
  assert.equal(valueOf(window, 'email'), 'ada.tester@example.test');
});

test('the AI\'s later answer replaces what the quick step typed (the answers come after the first fill)', { skip: !JSDOM }, async () => {
  const window = openPage(JSDOM, FORM);
  await window.__jobadabraExtensionFill([], PROFILE, null, '', false);
  assert.equal(valueOf(window, 'preferred'), 'Ada Tester', 'both parts in the label: the whole name before any AI answer');
  const summary = await window.__jobadabraExtensionFill([ai('preferred', 'Tester, Ada'), ai('email', 'ada.tester@example.test')], {}, null, '', false);
  assert.equal(valueOf(window, 'preferred'), 'Tester, Ada');
  assert.equal(valueOf(window, 'email'), 'ada.tester@example.test');
  assert.equal(summary.trace.find((row) => row.label === 'Preferred First & Last Name')?.outcome, 'filled');
});

test('a box the person edited after the quick step is never retyped by the AI\'s answer', { skip: !JSDOM }, async () => {
  const window = openPage(JSDOM, FORM);
  await window.__jobadabraExtensionFill([], PROFILE, null, '', false);
  const box = window.document.getElementById('preferred');
  box.value = 'Ada T.';
  box.removeAttribute('data-jobadabra-typed');   // what the person's own typing does (browser-form-fastpath.js follow: a trusted input event)
  await window.__jobadabraExtensionFill([ai('preferred', 'Ada Tester')], {}, null, '', false);
  assert.equal(valueOf(window, 'preferred'), 'Ada T.');
});

// Benchmark round 49029595611 (12 Dec 2026), form 103 run 3: the AI gave no reading of "Preferred First & Last Name" and the last name alone stayed in the box.
test('with no AI answer, a label naming both parts of a name takes the whole name; one naming one part takes that part', { skip: !JSDOM }, async () => {
  const labels = {a: 'Preferred First & Last Name', b: 'Vor- und Nachname', c: 'Nom et prénom', d: 'Prénom', e: 'Nachname', f: 'Last Name'};
  const form = `<form>${Object.entries(labels).map(([id, label]) => `<label for="${id}">${label.replace('&', '&amp;')}</label><input id="${id}" name="${id}">`).join('')}</form>`;
  const window = openPage(JSDOM, form);
  await window.__jobadabraExtensionFill([], PROFILE, null, '', false);
  assert.deepEqual(Object.keys(labels).map((id) => valueOf(window, id)), ['Ada Tester', 'Ada Tester', 'Ada Tester', 'Ada', 'Tester', 'Tester']);
  const nameless = openPage(JSDOM, form);
  await nameless.__jobadabraExtensionFill([], {...PROFILE, full_name: '', first_name: ''}, null, '', false);
  assert.equal(valueOf(nameless, 'a'), '', 'never half a name');
  const parts = openPage(JSDOM, form);
  await parts.__jobadabraExtensionFill([], {...PROFILE, full_name: ''}, null, '', false);
  assert.equal(valueOf(parts, 'a'), 'Ada Tester', 'made from its two parts');
});
