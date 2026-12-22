// A01 2/2 (owner, 19 Dec 2026: "Build it (Recommended)" on the drawer render): the drawer asks each thing once, in one numbered list, with the control its kind needs.
// Fictional labels, no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {askedItems, readyDrafts} from '../../../renderer/asked-items.js';

const labels = items => items.map(item => item.label);

test('each question is listed once, in the form\'s order, whichever lists of the report name it', () => {
  const state = {pending: ['Location (city, country) *', 'Do you live near the office?', 'Privacy policy'], missing: ['Location (city, country)'], manual: ['Privacy policy'], personalChoices: ['Do you live near the office?']};
  assert.deepEqual(labels(askedItems(state)), ['Location (city, country)', 'Do you live near the office?', 'Privacy policy']);
});

test('an agreement the pending list leaves out is still asked, so the count is the number of rows ("Check these 5" sat above 6)', () => {
  const items = askedItems({pending: ['Notice period'], manual: ['I agree']});
  assert.deepEqual(items.map(item => [item.label, item.kind]), [['Notice period', 'text'], ['I agree', 'tick']]);
});

test('a field with its own options carries them, and a rejecting question is marked', () => {
  const [visa, source] = askedItems({pending: ['Do you need a visa?', 'How did you hear about us?'], knockouts: ['Do you need a visa?'],
    choices: [{label: 'Do you need a visa?', options: ['Yes', 'No']}, {label: 'How did you hear about us?', options: ['Careers page', 'A friend', 'Other']}]});
  assert.deepEqual([visa.kind, visa.options, visa.knockout], ['choice', ['Yes', 'No'], true]);
  assert.deepEqual([source.kind, source.options.length, source.knockout], ['choice', 3, false]);
});

test('what the drawer cannot take is shown in the page: a file, a secret, fields the page did not name', () => {
  const items = askedItems({pending: ['Resume/CV', 'Password', '3 more fields']});
  assert.deepEqual(items.map(item => item.kind), ['page', 'page', 'page']);
  assert.equal(items[2].unnamed, 3);
});

test('a proposed value comes with its field, a guess said as one; a personal choice gets none', () => {
  const state = {pending: ['Time zone', 'Gender'], personalChoices: ['Gender'], proposals: [{label: 'Time zone', value: 'Central European Time', guess: true}, {label: 'Gender', value: 'Woman'}]};
  const [zone, gender] = askedItems(state);
  assert.deepEqual([zone.suggested, zone.guess], ['Central European Time', true]);
  assert.equal(gender.suggested, '');
});

test('a sign-in page, an empty report and no report ask nothing', () => {
  assert.deepEqual(askedItems({account: true, pending: ['Email']}), []);
  assert.deepEqual(askedItems({}), []);
  assert.deepEqual(askedItems(null), []);
});

test('two different fields with one label are both listed, answered in the form: their label cannot say which is meant', () => {
  const items = askedItems({pending: ['Start date', 'City', 'Start date *'], missing: ['Start date'], manual: ['City']});
  assert.deepEqual(items.map(item => [item.label, item.kind]), [['Start date', 'page'], ['City', 'tick'], ['Start date', 'page']]);
});

// Codex review on #5006, then every control a form can hand over (extension/page/open-asks.js typeOf): what one answer given in the drawer cannot fill is the page's.
test('each control of a form is asked the way one answer can fill it, else in the page', () => {
  const many = Array.from({length: 120}, (_, at) => `Country ${at + 1}`);
  const rows = [['Salary', 'text', [], 'text'], ['Why us?', 'textarea', [], 'text'], ['Years of experience', 'number', [], 'text'], ['Start date', 'date', [], 'text'], ['Email', 'email', [], 'text'],
    ['City', 'combobox', [], 'text'], ['Visa', 'radio', ['Yes', 'No'], 'choice'], ['Country', 'select', many, 'choice'], ['Languages', 'checkbox-group', ['English', 'French', 'German'], 'page', {multiple: true}],
    ['Skills', 'combobox', [], 'page', {multiple: true}], ['I have a driving licence', 'checkbox', [], 'page'], ['Only option', 'radio', ['Yes'], 'page'], ['Portfolio', 'file', [], 'page'], ['Signature', '', [], 'page'],
    ['I accept the terms', 'checkbox', [], 'tick', {agreement: true}]];
  const items = askedItems({pending: rows.map(([label]) => label), asks: rows.map(([label, type, options, , more]) => ({label, type, options, multiple: false, agreement: false, ...more})),
    choices: rows.filter(([, , options]) => options.length > 1).map(([label, , options]) => ({label, options: options.slice(0, 60)}))});
  assert.deepEqual(items.map(item => [item.label, item.kind]), rows.map(([label, , , kind]) => [label, kind]));
  assert.equal(items.find(item => item.label === 'Country').options.length, 120, 'a long list is offered whole, not its first 60');
  const [cut] = askedItems({pending: ['School'], asks: [{label: 'School', type: 'select', options: [], multiple: false}], choices: [{label: 'School', options: many.slice(0, 60)}]});
  assert.equal(cut.kind, 'page', 'a list too long to be sent whole is picked in the page');
});

// Owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)".
test('a several-choice question is answered here only when the page says each option can be set and read back', () => {
  const ask = {key: 'g-1', label: 'Languages', type: 'checkbox-group', options: ['English', 'French'], multiple: true, pickable: true}, kindOf = more => askedItems({pending: ['Languages'], asks: [{...ask, ...more}]})[0].kind;
  assert.deepEqual([kindOf({}), askedItems({pending: ['Languages'], asks: [ask]})[0].key], ['several', 'g-1']);
  for (const [why, more] of [['a menu or boxes the page draws itself', {pickable: false}], ['an older extension', {pickable: undefined}], ['a list not sent whole', {options: []}], ['no name to find it by', {key: ''}]]) assert.equal(kindOf(more), 'page', why);
  assert.equal(kindOf({agreement: true}), 'tick', 'an agreement is never a list of picks');
});

test('the answers to read first are the finished ones of a form in Ready to send, never an outline and never elsewhere', () => {
  const form = {pending: ['Why us? *', 'A project'], drafts: [{label: 'Why us? *', outline: false}, {label: 'A project', outline: true}]};
  assert.deepEqual(readyDrafts({state: 'ready_for_review'}, form), ['Why us?']);
  for (const [held, state] of [[{state: 'needs_user_handoff'}, form], [undefined, form], [{state: 'ready_for_review'}, null], [{state: 'ready_for_review'}, {}]]) assert.deepEqual(readyDrafts(held, state), []);
});

// A163, 22 Dec 2026, owner: "can't we just tick a checkbox, that will tick it on the headless browser?": an agreement the form asks as Yes/No radios or buttons is picked in the drawer, as the person's own press.
test('an agreement drawn as options is a choice to pick here; a checkbox agreement stays a tick; one with no key stays in the page', () => {
  const ask = {label: 'Data Consent', type: 'radio', options: ['Yes, I consent.', 'No, I do not consent.'], multiple: false, agreement: true, chooseable: true, key: 'k1'};
  const kind = more => askedItems({pending: ['Data Consent'], manual: ['Data Consent'], asks: [{...ask, ...more}]})[0];
  assert.deepEqual([kind({}).kind, kind({}).consent, kind({}).key], ['choice', true, 'k1']);
  assert.equal(kind({type: 'checkbox', options: []}).kind, 'tick');
  assert.equal(kind({key: ''}).kind, 'tick', 'no name to find it by: not picked here');
  assert.equal(kind({chooseable: false}).kind, 'tick', 'the page cannot say each option can be pressed: in the page');
  assert.equal(kind({options: ['Yes']}).kind, 'tick');
});

// A201, 22 Dec 2026, seen live on 0.9.97: the page waited for a consent its site never marked required; the drawer showed its words on a small label over a button, with no box to tick.
test('a consent the page waits for is asked with its own box, also when the site did not mark it required', () => {
  const label = 'I agree to the terms and conditions of the board and the employer and confirm that I have read the privacy notice';
  const consent = {key: 'k1', label, type: 'checkbox', agreement: true, required: false, text: `${label}.`, links: []};
  const news = {key: 'k2', label: 'Send me news about other jobs', type: 'checkbox', agreement: true, required: false, text: 'Send me news about other jobs', links: []};
  const [item, ...others] = askedItems({needs: label.slice(0, 60), asks: [consent, news]});
  assert.deepEqual([item.label, item.kind, item.agreement.key, others.length], [label, 'tick', 'k1', 0], 'the optional one nobody waits for is not asked');
  assert.deepEqual(askedItems({needs: '', asks: [consent, news]}), [], 'nothing waited for, nothing asked');
  assert.equal(askedItems({needs: label, manual: [label], asks: [consent]}).length, 1, 'named twice, asked once');
});
