// The fill's per-field record settled at the end (extension/trace-settle.js): what the page holds once every pass is done (8 Oct 2026, the live
// twin: Coop's "Formule d'appel" logged "left" twice while the page held the chosen "Monsieur").
import test from 'node:test';
import assert from 'node:assert/strict';
import { settleTrace, withoutCvOnOtherPages } from '../../extension/trace-settle.js';

const row = (label, outcome, extra = {}) => ({ label, type: 'combobox', outcome, source: 'kit', reason: outcome === 'left' ? 'dropdown that opens only on a real click' : '', ...extra });

test('one row per field; a fill is not undone by a later pass saying "left"', () => {
  const settled = settleTrace([row('Formule', 'filled'), row('Formule', 'left', { source: 'Claude (on the page)' }), row('SMS', 'left')]);
  assert.equal(settled.length, 2);
  assert.equal(settled.find((r) => r.label === 'Formule').outcome, 'filled');
});

test('the page at the end decides: filled meanwhile (a menu picked) is filled, empty again is left', () => {
  const settled = settleTrace([row('Formule', 'left'), row('Pays', 'filled', { type: 'select' })],
    [{ label: 'Formule', filled: true }, { label: 'Pays', filled: false }]);
  assert.deepEqual(settled.map((r) => [r.label, r.outcome, r.reason]),
    [['Formule', 'filled', 'filled by the end of the fill'], ['Pays', 'left', 'empty again at the end of the fill']]);
});

test('passwords and files keep their own outcome; no final read leaves the rows to decide', () => {
  const settled = settleTrace([row('Mot de passe', 'filled', { type: 'password' }), row('CV', 'filled', { type: 'file' })],
    [{ label: 'Mot de passe', filled: false }, { label: 'CV', filled: false }]);
  assert.ok(settled.every((r) => r.outcome === 'filled'));
  assert.equal(settleTrace([row('A', 'left')], null)[0].outcome, 'left');
});

test('a box the page kept emptying says so in its reason', () => {
  const settled = settleTrace([row('Prénom', 'filled', { type: 'text' }), row('Nom', 'filled', { type: 'text' })],
    [{ label: 'Prénom', field: 'first', filled: false }, { label: 'Nom', field: 'last', filled: false }], [{ field: 'first', times: 5 }]);
  assert.match(settled[0].reason, /^empty again at the end of the fill: the page emptied it after we typed it 5 times/);
  assert.equal(settled[1].reason, 'empty again at the end of the fill');
});

// Why (17 Dec 2026, coordinator 27, after the owner's Grafana and GitLab forms): a box given real typing says so in the fill's record, kept or not.
test('a box typed for real says so: kept when it holds its answer, still refused when it does not', () => {
  const trace = [{label: 'How did you hear?', type: 'text', outcome: 'left', source: 'kit', reason: 'answer given, but the field did not take it'},
    {label: 'Current company', type: 'text', outcome: 'left', source: 'kit', reason: 'answer given, but the field did not take it'},
    {label: 'Email', type: 'text', outcome: 'filled', source: 'your details', reason: ''}];
  const finalFields = [{label: 'How did you hear?', field: 'hear', filled: true}, {label: 'Current company', field: 'company', filled: false}, {label: 'Email', field: 'mail', filled: true}];
  const readBack = [{field: 'hear', type: 'text', state: 'committed', real: 'kept'}, {field: 'company', type: 'text', state: 'empty', real: 'lost'}, {field: 'mail', type: 'text', state: 'committed'}];
  const rows = settleTrace(trace, finalFields, [], readBack);
  assert.deepEqual(rows.map(row => [row.label, row.outcome, row.reason]), [
    ['How did you hear?', 'filled', 'typed for real: the site kept it'],
    ['Current company', 'left', 'typed for real, and the site still did not keep it: left for you'],
    ['Email', 'filled', '']]);
});

test('the Word document of the same CV is the CV: its slot settles the CV row', () => {
  const rows = settleTrace([{label: 'CV', type: 'file', source: 'your CV', outcome: 'filled', reason: ''}], [], [], [{type: 'file', file: 'CV_Ada.docx', state: 'unknown'}], 'CV_Ada.pdf');
  const same = settleTrace([{label: 'CV', type: 'file', source: 'your CV', outcome: 'filled', reason: ''}], [], [], [{type: 'file', file: 'CV_Ada.pdf', state: 'unknown'}], 'CV_Ada.pdf');
  assert.deepEqual(rows, same);
  assert.notDeepEqual(rows, settleTrace([{label: 'CV', type: 'file', source: 'your CV', outcome: 'filled', reason: ''}], [], [], [], 'CV_Ada.pdf'), 'and the slot does change the row');
});

// 21 Dec 2026: all 5 "CV, required: no place to attach it" of two weeks of the owner's fills were pages with no CV field at all (sign-in, sign-up, an e-mail code, a closed posting's job list).
test('a sign-in page and a job list say nothing about a CV; a form whose CV slot was not found still does', () => {
  const cv = row('CV', 'left', { type: 'file', source: 'your CV', reason: 'no place to attach it was found on this page', required: true });
  const said = (page, more = {}) => withoutCvOnOtherPages([row('Email', 'filled'), cv], { page, ...more }).some((r) => r.label === 'CV');
  assert.equal(said({ role: 'account' }), false);
  assert.equal(said({ role: 'form', byFields: true }, { fields: [{ label: 'Search', required: false }] }), false, 'a job list\'s filters');
  assert.equal(said({ role: 'form' }), true, 'judged an application form: its slot was missed');
  assert.equal(said({ role: 'form', byFields: true }, { contact: 2 }), true, 'a form on the posting\'s own page asks for the person');
  assert.equal(said({ role: 'form', byFields: true }, { fields: [{ label: 'Motivation', required: true }] }), true);
  assert.equal(said({ role: 'account' }, { files: true }), true, 'an account page with a file field');
  assert.equal(said({}), true, 'nobody judged the page');
  const given = { ...cv, outcome: 'filled' };
  assert.deepEqual(withoutCvOnOtherPages([given], { page: { role: 'account' } }), [given], 'a CV that went in is always said');
});
