// Guard: safety — the sent application lists a statement as accepted for the person only when its box still stood as we left it at Send. A box the person unticked is never listed
// (owner's rule "All, never ask", 23 Dec 2026; a false record of a legal statement). A real page, the real fill, the real reading at Send.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withHeld } from '../src/fill-values.js';
import { runData } from '../src/extension-run-record.js';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom();
const CERTIFY = `I hereby certify that I have not knowingly withheld any information ${'that might matter to this employer '.repeat(18)}and that my answers are true.`;
const HTML = `<form><label><input id="plain" type="checkbox">${CERTIFY}</label>
  <fieldset><legend>I have read and agree to the Mutual Agreement to Arbitrate Claims.</legend><label><input id="arb" type="checkbox" required>I acknowledge</label></fieldset>
  <label for="menu">Applicant statement</label><select id="menu"><option value="">Choose</option><option value="y">I acknowledge</option><option value="n">I do not acknowledge</option></select></form>`;
const agree = (field, value = 'checked') => ({ field, value, category: 'legal', use: 'kind', consent: true });
const ANSWERS = [agree('plain'), agree('arb'), agree('menu', 'I acknowledge')];
// Fill, let the person act, then the form as it stands at Send -> the kept rows.
const sent = async (act = () => {}) => {
  const page = openPage(JSDOM, HTML);
  try {
    const result = await page.__jobadabraExtensionFill(ANSWERS, {}, null, '', true);
    const rows = runData({ trace: JSON.parse(JSON.stringify(result.trace)) }).fields;
    act(id => page.document.getElementById(id), page);
    return withHeld(rows, JSON.parse(JSON.stringify(page.__jobadabraHeldAtPress())));
  } finally { page.close(); }
};
const accepted = rows => rows.filter(row => row.accepted === true).map(row => row.label);

test('accepted and left alone: each is listed, in its full words', { skip: !JSDOM }, async () => {
  const listed = accepted(await sent());
  assert.equal(listed.length, 3, JSON.stringify(listed));
  assert.ok(listed.includes(CERTIFY), 'over 500 characters, whole');
  assert.ok(listed.some(label => label.includes('Mutual Agreement to Arbitrate Claims')), 'a field set around one box: the statement, not only "I acknowledge"');
});

test('accepted, then unticked by the person before Send: not in the list, and not kept as an answer', { skip: !JSDOM }, async () => {
  const rows = await sent(at => { at('arb').click(); });
  assert.ok(!accepted(rows).some(label => label.includes('Arbitrate')));
  const row = rows.find(each => each.label.includes('Arbitrate'));
  assert.deepEqual([row.outcome, row.source, row.value], ['left', 'you', '']);
  assert.equal(accepted(rows).length, 2);
});

test('another option picked by the person is their answer, never one accepted for them', { skip: !JSDOM }, async () => {
  const rows = await sent((at, page) => { at('menu').value = 'n'; at('menu').dispatchEvent(new page.Event('change', { bubbles: true })); });
  const row = rows.find(each => each.label === 'Applicant statement');
  assert.deepEqual([row.accepted, row.source, row.value], [undefined, 'you', 'I do not acknowledge']);
});

test('a statement on a step that is gone at Send is not said to be accepted: only that it was ticked while filling', { skip: !JSDOM }, async () => {
  const rows = await sent(at => { at('plain').closest('label').remove(); });
  const row = rows.find(each => each.label === CERTIFY);
  assert.deepEqual([row.accepted, row.source, row.outcome], [undefined, 'your consent setting', 'filled']);
});

test('a box the person had ticked themselves is theirs', { skip: !JSDOM }, async () => {
  const page = openPage(JSDOM, HTML);
  try {
    page.document.getElementById('arb').click();
    const { trace } = await page.__jobadabraExtensionFill(ANSWERS, {}, null, '', true);
    assert.equal(trace.find(row => row.label.includes('Arbitrate')).source, 'you');
  } finally { page.close(); }
});
