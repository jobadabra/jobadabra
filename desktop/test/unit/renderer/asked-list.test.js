// A01 2/2 (owner, 19 Dec 2026: "Build it (Recommended)" on the drawer render; "Tick in the drawer" for agreements): one list, each question once, each answer written as it is given.
// Fictional labels, no page, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {askedList} = await import('../../../renderer/pages/asked-list.js');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const button = (node, words) => [...node.querySelectorAll('button')].find(one => words.test(one.textContent));
const recorder = (answer = 'done') => { const calls = []; return {calls, write: async (item, value, {last}) => { calls.push([item.label, value, last]); return answer; }}; };
const TERMS = 'I certify that everything here is accurate, as the privacy notice asks.';
const asks = [{key: 'r-1', type: 'checkbox', agreement: true, label: 'I certify this is accurate', text: TERMS, links: [{text: 'privacy notice', url: 'https://jobs.example/privacy'}]}];
const change = (node, set, type) => { Object.assign(node, set); for (const run of node.listeners?.[type] || []) run({target: node}); };
const FORM = {asks, pending: ['City', 'Do you need a visa?'], manual: ['I certify this is accurate'], choices: [{label: 'Do you need a visa?', options: ['Yes', 'No']}]};

test('every question has one row, and the number left is the number of rows', () => {
  const list = askedList(FORM, recorder());
  assert.deepEqual([...list.querySelectorAll('.ss-need-title')].map(node => node.textContent), ['City', 'Do you need a visa?', 'I certify this is accurate']);
  assert.equal(list.left(), 3);
  assert.equal(askedList({}), null);
});

test('answers go in one at a time, and only the last one lets the run go on', async () => {
  const {calls, write} = recorder(), list = askedList(FORM, {write}), [city, visa, agree] = [...list.querySelectorAll('li')];
  const input = city.querySelector('.ss-ask-input');
  change(input, {value: 'Berlin'}, 'input');
  button(city, /^Use$/).click(); await settle();
  button(visa, /^No$/).click(); await settle();
  const box = agree.querySelector('input');
  change(box, {checked: true}, 'change'); await settle();
  assert.deepEqual(calls, [['City', {value: 'Berlin'}, false], ['Do you need a visa?', {value: 'No'}, false], ['I certify this is accurate', {tick: true, key: 'r-1', text: TERMS}, true]]);
  assert.equal(list.left(), 0);
  assert.equal(list.used(), true);
});

// Codex and Claude review on #5006: two quick answers each saw the other still open, so both went as "more to come" and the run never went on.
test('two answers given before the first is written: one goes in at a time, and the second is the last', async () => {
  const calls = [], open = [], write = (item, {value}, {last}) => { calls.push([item.label, value, last]); return new Promise(resolve => open.push(resolve)); };
  const list = askedList({pending: ['Salary', 'Notice period']}, {write}), rows = [...list.querySelectorAll('li')];
  rows.forEach((row, n) => change(row.querySelector('.ss-ask-input'), {value: `answer ${n}`}, 'input'));
  rows.forEach(row => button(row, /^Use$/).click());
  await settle();
  assert.deepEqual(calls, [['Salary', 'answer 0', false]], 'the second waits for the first');
  open[0]('done'); await settle();
  assert.deepEqual(calls.at(-1), ['Notice period', 'answer 1', true]);
  open[1]('done'); await settle();
  assert.equal(list.left(), 0);
});

test('when the first of two quick answers is refused, the second is not the last; trying again is', async () => {
  const calls = [], replies = ['refused', 'done', 'done'], write = async (item, answer, {last}) => { calls.push([item.label, last]); return replies.shift(); };
  const list = askedList({pending: ['Salary', 'Notice period']}, {write}), rows = [...list.querySelectorAll('li')];
  rows.forEach(row => change(row.querySelector('.ss-ask-input'), {value: 'x'}, 'input'));
  rows.forEach(row => button(row, /^Use$/).click());
  await settle(); await settle();
  button(rows[0], /^Use$/).click(); await settle();
  assert.deepEqual(calls, [['Salary', false], ['Notice period', false], ['Salary', true]]);
});

test('an empty answer is never sent, and a refused one stays in its box to be tried again', async () => {
  let reply = 'refused';
  const calls = [], list = askedList({pending: ['City']}, {write: async (item, value) => { calls.push(value); return reply; }});
  const input = list.querySelector('.ss-ask-input'), use = button(list, /^Use$/);
  use.click(); await settle();
  assert.deepEqual(calls, [], 'nothing typed: nothing sent');
  change(input, {value: 'Berlin'}, 'input');
  use.click(); await settle();
  assert.deepEqual([use.disabled, input.disabled, input.value, list.left()], [false, false, 'Berlin', 1], 'refused: still open, with what was typed');
  reply = 'done';
  use.click(); await settle();
  assert.deepEqual([calls.length, list.left()], [2, 0]);
});

test('drawing the list writes nothing: a suggested answer waits for Use, an agreement starts unticked', async () => {
  const {calls, write} = recorder();
  const list = askedList({...FORM, proposals: [{label: 'City', value: 'Berlin'}, {label: 'Do you need a visa?', value: 'No'}, {label: 'I certify this is accurate', value: 'Yes'}]}, {write});
  await settle();
  assert.deepEqual(calls, []);
  assert.ok(!list.querySelectorAll('li')[2].querySelector('input').checked);
  button(list.querySelectorAll('li')[1], /^Use$/).click(); await settle();
  assert.deepEqual(calls, [['Do you need a visa?', {value: 'No'}, false]]);
});

test('a tick the page refused is taken off again, so the drawer never says more than the page', async () => {
  const list = askedList({manual: ['I certify this is accurate'], asks}, recorder('refused')), box = list.querySelector('input');
  change(box, {checked: true}, 'change'); await settle();
  assert.equal(box.checked, false);
  assert.equal(box.disabled, false);
  assert.equal(list.left(), 1);
});

test('a closed form keeps the answer boxes, writes nothing and offers no tick or page button', () => {
  const list = askedList({...FORM, pending: [...FORM.pending, 'Password']}, {typed: {City: 'Berlin'}});
  assert.deepEqual(list.answers().map(one => [one.question, one.value]), [['City', 'Berlin'], ['Do you need a visa?', '']]);
  assert.equal(button(list, /^Use$/), undefined);
  assert.equal(list.querySelectorAll('li')[3].querySelector('input'), null);
});

test('what only the page can take opens the page at that field', () => {
  const shown = [], list = askedList({pending: ['Password']}, {...recorder(), showInPage: label => shown.push(label)});
  list.querySelector('button').click();
  assert.deepEqual(shown, ['Password']);
});

test('the agreement shows the page\'s whole text and its links before it can be ticked; without that text it is ticked on the page', () => {
  const row = askedList(FORM, recorder()).querySelectorAll('li')[2];
  assert.match(row.textContent, /everything here is accurate, as the privacy notice asks/);
  assert.equal(row.querySelector('a').title, 'https://jobs.example/privacy');
  const unknown = askedList({manual: ['I agree']}, recorder());
  assert.equal(unknown.querySelector('input'), null);
  // Why-changed: Open in form — owner, 23 Dec 2026, on the pictures, via coordinator 27, "Yes, build it (Recommended)": what only the page can take, or did not take once, has one button, "Finish in live preview".
  assert.match(unknown.querySelector('button').textContent, /^Finish in live preview$/);
});

test('unticking here unticks the page, and the row is open again', async () => {
  const {calls, write} = recorder(), list = askedList({manual: ['I certify this is accurate'], asks}, {write}), box = list.querySelector('input');
  change(box, {checked: true}, 'change'); await settle();
  assert.equal(list.left(), 0);
  change(box, {checked: false}, 'change'); await settle();
  assert.deepEqual(calls.at(-1), ['I certify this is accurate', {tick: false, key: 'r-1', text: TERMS}, false]);
  assert.equal(list.left(), 1);
});

// Codex review on #5006: an open page that takes no answer from the app drew boxes without Use, so what was typed there went nowhere.
test('no box without a way to save it: an open page that takes no answer gets its questions as lines only', () => {
  const list = askedList(FORM, {namesOnly: true, typed: {City: 'Berlin'}});
  assert.deepEqual([...list.querySelectorAll('.ss-need-title')].map(node => node.textContent), ['City', 'Do you need a visa?', 'I certify this is accurate']);
  assert.deepEqual([...list.querySelectorAll('input'), ...list.querySelectorAll('select'), ...list.querySelectorAll('button')], []);
  assert.deepEqual(list.answers(), [], 'nothing to keep, so text typed on an earlier card is not overwritten');
  assert.equal(list.left(), 3);
});

// Codex review on #5006: picking English wrote it, marked the question done and let the run go on without French.
test('a question that takes several answers is never written here: it stays open, and the run does not go on after the other answers', async () => {
  const languages = {label: 'Languages', options: ['English', 'French', 'German']}, {calls, write} = recorder(), shown = [];
  const list = askedList({pending: ['Languages', 'Salary'], choices: [languages], asks: [{...languages, type: 'checkbox-group', multiple: true}]}, {write, showInPage: label => shown.push(label)}), [several, salary] = [...list.querySelectorAll('li')];
  assert.deepEqual([...several.querySelectorAll('button')].map(node => node.textContent), ['Finish in live preview'], 'no option to press');
  assert.equal(list.next().question, 'Salary', 'what can be answered here comes first');
  change(salary.querySelector('.ss-ask-input'), {value: '95000'}, 'input');
  button(salary, /^Use$/).click(); await settle();
  assert.deepEqual(calls, [['Salary', {value: '95000'}, false]], 'not the last answer, so nothing resumes');
  assert.deepEqual([list.left(), list.next().kind], [1, 'page']);
  several.querySelector('button').click();
  assert.deepEqual(shown, ['Languages']);
});

// Owner, 21 Dec 2026 ("Yes, ship it (Recommended)", with the pictures): a long text gets the paragraph box, a date the date picker; both still wait for Use.
test('a long text is asked in a paragraph box where Enter is a new line, and a date with the date picker; both are written on Use only', async () => {
  const {calls, write} = recorder();
  const list = askedList({pending: ['Why us?', 'Earliest start date'], asks: [{label: 'Why us?', type: 'textarea', options: []}, {label: 'Earliest start date', type: 'date', options: []}]}, {write});
  const [long, date] = [...list.querySelectorAll('li')], box = long.querySelector('textarea'), day = date.querySelector('input');
  assert.ok(box, 'a paragraph box');
  assert.equal(day.type, 'date');
  change(box, {value: 'First line\nSecond line'}, 'input');
  for (const run of box.listeners?.keydown || []) run({key: 'Enter', isComposing: false});
  await settle();
  assert.deepEqual(calls, [], 'Enter adds a line, it does not send');
  button(long, /^Use$/).click(); await settle();
  change(day, {value: '2027-03-01'}, 'input');
  button(date, /^Use$/).click(); await settle();
  assert.deepEqual(calls.map(([label, answer]) => [label, answer.value]), [['Why us?', 'First line\nSecond line'], ['Earliest start date', '1 March 2027']]);
});

test('an agreement is ticked in the drawer only when the page gave one checkbox of that name with its whole text; anything else is read and ticked on the page', () => {
  const boxes = given => { const list = askedList({manual: ['I certify this is accurate'], asks: given}, {...recorder()}); return [list.querySelectorAll('input').length, /Finish in live preview/.test(list.textContent)]; };
  assert.deepEqual(boxes(asks), [1, false], 'the control');
  for (const [why, given] of [['its text is not known whole', [{...asks[0], text: ''}]], ['a menu', [{...asks[0], type: 'select'}]], ['two boxes of one name', [asks[0], {...asks[0], key: 'r-2'}]], ['no key', [{...asks[0], key: ''}]], ['not reported', []]])
    assert.deepEqual(boxes(given), [0, true], why);
  assert.equal(askedList({pending: ['I certify this is accurate'], asks}, recorder()).querySelector('input').type, 'checkbox', 'the report alone says it is an agreement: never a text box');
});

test('an agreement that begins with its own name says it once; what only the page can take says so to the main button', () => {
  const told = given => { const list = askedList({manual: [given.label], asks: [given]}, recorder()); return [list.querySelectorAll('.ss-need-title').length, list.next().onPage]; };
  assert.deepEqual(told({...asks[0], label: 'I certify that everything here is accurate'}), [0, false]);
  assert.deepEqual(told(asks[0]), [1, false], 'another name than its first words stays above it');
  assert.deepEqual(told({...asks[0], text: ''}), [1, true]);
});

// Owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)": several options are pressed, then Use puts exactly those into the form.
const TOOLS = ['Amplitude', 'BigQuery', 'dbt', 'Excel', 'Looker', 'Python (pandas, NumPy)', 'Tableau'];
const severalOf = (label, options) => ({pending: [label], asks: [{key: 'g-1', label, type: 'checkbox-group', options, multiple: true, pickable: true}]});

test('several short options are pressed, and only Use writes them, as the form names them', async () => {
  const {calls, write} = recorder(), list = askedList(severalOf('Languages', ['English', 'French', 'German']), {write});
  assert.match(list.textContent, /Pick all that apply/);
  button(list, /^Use$/).click(); await settle();
  assert.deepEqual(calls, [], 'nothing picked: nothing sent');
  for (const pick of [/^German$/, /^English$/, /^French$/, /^French$/]) button(list, pick).click();
  await settle();
  assert.deepEqual(calls, [], 'a pick alone writes nothing');
  button(list, /^Use$/).click(); await settle();
  assert.deepEqual(calls, [['Languages', {key: 'g-1', picks: ['English', 'German']}, true]]);
  assert.equal(list.left(), 0);
});

test('a longer list is ticked in a menu, and an option with a comma in it stays one option, also when the drawer is drawn again', async () => {
  const {calls, write} = recorder(), form = severalOf('Tools', TOOLS), first = askedList(form, {write}), menu = () => globalThis.document.querySelector('.ui-multi');
  const tick = name => menu().listeners.click[0]({target: [...menu().querySelectorAll('button')].find(one => one.dataset.id === name)});
  assert.equal(menu(), null, 'no list in the window until it is opened');
  first.querySelector('.select-button').click();
  tick('Python (pandas, NumPy)'); tick('Excel');
  assert.equal(menu().querySelector('.ui-multi-clear').textContent, 'Clear', 'words, not a key');
  assert.match(first.querySelector('.select-button').textContent, /Excel, Python \(pandas, NumPy\)/);
  assert.deepEqual(first.answers().map(({key, picks}) => ({key, picks})), [{key: 'g-1', picks: ['Excel', 'Python (pandas, NumPy)']}], 'handed on as picks, not as text');
  const typed = Object.fromEntries(first.answers().map(one => [one.question, one.value])), again = askedList(form, {write, typed});
  button(again, /^Use$/).click(); await settle();
  assert.deepEqual(calls, [['Tools', {key: 'g-1', picks: ['Excel', 'Python (pandas, NumPy)']}, true]]);
  menu().remove();
});

test('a suggestion picks only options the form offers; on a closed form there is nothing to press', () => {
  const form = {...severalOf('Languages', ['English', 'French']), proposals: [{label: 'Languages', value: 'French && Klingon'}]};
  const [answer] = askedList(form, recorder()).answers();
  assert.equal(answer.value, '["French"]');
  const closed = askedList(form);
  assert.deepEqual([closed.querySelectorAll('button').length, closed.answers()], [0, []]);
  assert.equal(askedList(form, {...recorder(), typed: {Languages: 'French, English'}}).answers()[0].picks.length, 0, 'words typed before are no picks, and break nothing');
});

test('a number of the form is asked in a number box', () => {
  const list = askedList({pending: ['Years'], asks: [{key: 'n', label: 'Years', type: 'number', options: [], multiple: false}]}, recorder());
  assert.equal(list.querySelector('input').type, 'number');
});

// A112: a pick the open page refused looked chosen although the page did not have it.
test('a choice the page refuses is not shown as chosen, and its draft is taken back', async () => {
  const kept = [], list = askedList({pending: ['Visa'], choices: [{label: 'Visa', options: ['Yes', 'No']}]}, {write: async () => 'refused', keep: (item, value, why) => kept.push([item.label, value, why])});
  button(list, /^No$/).click(); await settle(); await settle();
  assert.deepEqual([...list.querySelectorAll('button')].filter(one => one.getAttribute('aria-pressed') === 'true'), []);
  assert.deepEqual(kept, [['Visa', 'No', 'kept'], ['Visa', null, 'refused']]);
});

// Early review of A112: a browser that timed out is no refusal by the page.
test('a write that failed for another reason keeps the pick, with Use to try again', async () => {
  const kept = [], list = askedList({pending: ['Visa'], choices: [{label: 'Visa', options: ['Yes', 'No']}]}, {write: async () => 'failed', keep: (item, value, why) => kept.push(why)});
  button(list, /^No$/).click(); await settle(); await settle();
  assert.deepEqual([...list.querySelectorAll('button')].filter(one => one.getAttribute('aria-pressed') === 'true').map(one => one.textContent), ['No']);
  assert.ok(button(list, /^Use$/));
  assert.deepEqual(kept, ['kept']);
});

// A163 (22 Dec 2026, owner: "I should see a checkbox to tick"): a consent the form asks as two options, the agreeing one named by the answer call's reading.
const CONSENT = {manual: ['Data Consent'], asks: [{key: 'k-1', type: 'radio', agreement: true, chooseable: true, agrees: 'I agree', label: 'Data Consent', options: ['I agree', 'No, I do not agree'], text: 'Data Consent: keep my data for future roles.'}]};

test('a two-option consent is one unticked checkbox: ticking it picks the agreeing option, never the other', async () => {
  const {calls, write} = recorder(), list = askedList(CONSENT, {write}), box = list.querySelector('input');
  assert.deepEqual([box.type, !!box.checked, calls], ['checkbox', false, []]);
  change(box, {checked: false}, 'change'); await settle();
  assert.deepEqual(calls, [], 'an untick answers nothing');
  change(box, {checked: true}, 'change'); await settle();
  assert.deepEqual([calls.map(call => call[1]), list.left()], [[{key: 'k-1', choose: 'I agree', options: ['I agree', 'No, I do not agree']}], 0]);
});

for (const result of ['refused', 'failed']) {
  test(`a consent the page ${result === 'refused' ? 'refused' : 'did not take'} is unticked, open, said on the row, with no second button beside its box`, async () => {
    const list = askedList(CONSENT, {write: async () => result});
    change(list.querySelector('input'), {checked: true}, 'change'); await settle(); await settle();
    assert.deepEqual([!!list.querySelector('input').checked, list.left(), list.answers().filter(answer => answer.choose).length], [false, 1, 0]);
    assert.match(list.querySelector('.ss-ask-said').textContent, /did not take this answer$/);
    assert.equal(list.querySelectorAll('button').length, 0);
  });
}

test('while an answer is on its way the row says so, and nothing is said once the page holds it', async () => {
  let done; const list = askedList({pending: ['City']}, {write: () => new Promise(resolve => { done = resolve; })}), row = list.querySelector('li');
  change(row.querySelector('.ss-ask-input'), {value: 'Zurich'}, 'input');
  button(row, /^Use$/).click(); await settle();
  assert.match(row.querySelector('.ss-ask-said').textContent, /Putting it in the form/);
  done('done'); await settle();
  assert.deepEqual([row.querySelector('.ss-ask-said'), /Filled in the page/.test(row.textContent)], [null, true]);
});

test('a consent with no clear agreeing option stays a menu of the form\'s options', () => {
  const unread = {...CONSENT.asks[0], agrees: undefined};
  const list = askedList({...CONSENT, asks: [unread]}, recorder());
  assert.equal(list.querySelector('input[type=checkbox]'), null);
});

// A218 (27, seen live 22 Dec 2026): a drafted answer of 370 characters sat in a one-line box, so the person could not read what Use would put in the form.
test('a drafted text answer is shown whole, in a box that grows with it and takes no line breaks', async () => {
  const draft = 'I run the on-call rota and cut its pages by half. '.repeat(8).trim();
  const {calls, write} = recorder(), list = askedList({pending: ['Additional Information'], drafts: [{label: 'Additional Information', value: draft}], suggested: {'Additional Information': draft}}, {write, typed: {'Additional Information': draft}});
  const box = list.querySelector('textarea');
  assert.ok(box, 'the form’s own field is one line, and the draft still has to be readable');
  assert.equal(box.value, draft);
  assert.deepEqual([box.rows, box.className.split(' ').includes('line-box')], [1, true]);
  change(box, {value: 'first\nsecond'}, 'input');
  assert.equal(box.value, 'first second', 'a pasted line break never reaches a one-line field');
  let stopped = 0;
  for (const run of box.listeners.keydown) run({key: 'Enter', target: box, preventDefault: () => { stopped += 1; }});
  await settle();
  assert.ok(stopped, 'Enter starts no new line');
  assert.deepEqual(calls, [['Additional Information', {value: 'first second'}, true]], 'and presses Use, as before');
});

// A243 (27, 23 Dec 2026, seen live): a list the page searches was drawn as an empty text box, with none of its choices.
const HEARD = {pending: ['How did you hear about us?'], asks: [{key: 'h-1', type: 'combobox', label: 'How did you hear about us?', options: ['LinkedIn', 'Podcast', 'A friend of mine', 'Our own newsletter', 'Other'], search: true}]};
test('a searched list shows its choices; "Not in this list…" opens a box for own words, and a choice can still be picked', async () => {
  const {calls, write} = recorder('failed'), list = askedList(HEARD, {write}), menu = () => list.querySelector('select');
  assert.deepEqual([...menu().children].map(option => option.textContent).slice(1), [...HEARD.asks[0].options, 'Not in this list…']);
  change(menu(), {value: 'Podcast'}, 'change'); await settle();
  assert.deepEqual(calls.at(-1), ['How did you hear about us?', {value: 'Podcast'}, true]);
  change(menu(), {value: [...menu().children].at(-1).value}, 'change'); await settle();
  assert.equal(calls.length, 1, 'that choice is no answer');
  const box = list.querySelector('textarea');
  assert.deepEqual([box.value, list.answers().map(each => each.value)], ['', ['']]);
  change(box, {value: 'Your careers page'}, 'input');
  button(list, /^Use$/).click(); await settle();
  assert.deepEqual(calls.at(-1), ['How did you hear about us?', {value: 'Your careers page'}, true]);
  change(menu(), {value: 'LinkedIn'}, 'change'); await settle();
  assert.deepEqual([calls.at(-1)[1], list.querySelector('textarea')], [{value: 'LinkedIn'}, null]);
});

test('"Not in this list…" and the words typed under it stay over a redraw', async () => {
  const memory = {}, how = {write: async () => 'failed', memory}, list = askedList(HEARD, how), menu = list.querySelector('select');
  change(menu, {value: [...menu.children].at(-1).value}, 'change');
  assert.ok(askedList(HEARD, how).querySelector('textarea'), 'open, with nothing typed yet');
  assert.equal(askedList(HEARD, {...how, typed: {'How did you hear about us?': 'Your careers page'}}).querySelector('textarea').value, 'Your careers page');
});

// 27, 23 Dec 2026: "Finish in live preview" went by the label alone: two fields of one name were found by neither press, and a field with no name never.
test('two fields of one name and one with none each go to their own place, and only the one the live view stands at loses its button', () => {
  const state = {pending: ['Employer', 'Employer', 'A required field'], asks: [{key: 'e-1', type: 'text', label: 'Employer'}, {key: 'e-2', type: 'text', label: 'Employer'}]}, went = [];
  const how = {write: async () => 'done', showInPage: (label, item) => went.push([label, item.place])}, buttonsOf = list => [...list.querySelectorAll('li')].map(row => button(row, /live preview/));
  for (const one of buttonsOf(askedList(state, how))) one.click();
  assert.deepEqual(went, [['Employer', {key: 'e-1'}], ['Employer', {key: 'e-2'}], ['A required field', {unnamed: 1}]]);
  assert.deepEqual(buttonsOf(askedList(state, {...how, inView: JSON.stringify({key: 'e-2'})})).map(Boolean), [true, false, true]);
});
