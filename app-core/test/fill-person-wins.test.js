// Guard: safety — on a reopened form the person's own answer is typed before the kit's, the details' and the AI's, and a field they cleared is offered, never filled.
// Why (20 Dec 2026, the 70% test): Fill it again typed the kit's "3 months" over the person's "2 months" and filled the company they had cleared.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadJsdom, openPage } from './helpers/page.js';
import { keptBoxes } from '../../desktop/lib/kept-boxes.js';
import { answersFromSnapshot } from '../../desktop/lib/ready-handoff.js';
import { handoffOf } from '../../desktop/ready-fill/live.mjs';
import { keptTheirs, theirsOf } from '../../desktop/lib/kept-theirs.js';

const JSDOM = await loadJsdom(), skip = JSDOM ? false : 'jsdom is not installed here';
const field = (id, label, type = 'text') => `<div class="field"><label for="${id}">${label} *</label><input id="${id}" name="${id}" type="${type}" required></div>`;
const FORM = field('first_name', 'First name') + field('email', 'Email', 'email') + field('phone', 'Phone', 'tel') + field('q1', 'Notice period') + field('q2', 'Current company');
const DETAILS = { first_name: 'Ada', last_name: 'Tester', email: 'ada@example.test', phone: '+41790000000' };
const kit = (field, question, value) => ({ field, question, value, source: 'kit', confidence: 'high' });
const KIT = [kit('q1', 'Notice period', '3 months'), kit('q2', 'Current company', 'Acme')];
const mine = (field, label, value) => ({ field, label, value, mine: true }), gone = (field, label) => ({ field, label, cleared: true });
const open = (html = FORM) => openPage(JSDOM, `<form>${html}<button>Send</button></form>`);
const fill = (window, answers, keptAnswers, details = DETAILS) => window.__jobadabraExtensionFill(answers, details, keptAnswers ? { keptAnswers } : null, '', false);
const values = window => Object.fromEntries([...window.document.querySelectorAll('input')].map(el => [el.id, el.value]));
const rowOf = (summary, label) => summary.trace.find(row => row.label.startsWith(label));

test('what the person typed wins over the kit and over each saved detail', { skip }, async () => {
  const window = open();
  await fill(window, KIT, [mine('q1', 'Notice period *', '2 months'), mine('first_name', 'First name *', 'Adele'), mine('email', 'Email *', 'other@example.test'), mine('phone', 'Phone *', '+41791111111')]);
  assert.deepEqual(values(window), { first_name: 'Adele', email: 'other@example.test', phone: '+41791111111', q1: '2 months', q2: 'Acme' });
});

test('a field the person cleared stays empty whoever has an answer, in this pass and a later one, and stays a required question', { skip }, async () => {
  const window = open();
  const cleared = [gone('q2', 'Current company *'), gone('first_name', 'First name *'), gone('email', 'Email *'), gone('phone', 'Phone *')];
  const first = await fill(window, KIT, cleared);
  const later = await fill(window, [{ field: 'q2', value: 'Acme AG', source: 'Claude (on the page)', confidence: 'high' }], null, {});
  assert.deepEqual(values(window), { first_name: '', email: '', phone: '', q1: '3 months', q2: '' });
  for (const summary of [first, later]) { assert.equal(summary.unfilledRequired, 4); assert.equal(rowOf(summary, 'Current company').outcome, 'left'); }
  assert.equal(rowOf(first, 'Current company').reason, 'proposed for you to confirm', 'the kit\'s answer is offered');
});

// "The person wins" is about what they typed or changed in this form (`mine`). What the app typed is the app's: `by` says from where ('details' = Your details, 'other' = the kit, the AI or a setting; none = nobody recorded it).
test('what the app typed in an earlier fill: the kit\'s or the AI\'s reading of a box stays, and waits for the answer call anywhere else', { skip }, async () => {
  const window = open(), before = (field, label, value) => ({ field, label, value, mine: false, by: 'other' });
  await fill(window, [KIT[0]], [before('q1', 'Notice period *', '1 month'), before('first_name', 'First name *', 'Ada M.'), before('q2', 'Current company *', 'Unchecked AG')]);
  assert.deepEqual([values(window).q1, values(window).first_name, values(window).q2], ['1 month', 'Ada M.', '']);
  await fill(window, [{ field: 'q2', value: 'Checked AG', source: 'Claude (on the page)', confidence: 'high' }], null, {});
  assert.equal(values(window).q2, 'Checked AG', 'the answer call speaks for a value no one gave by hand');
});

test('a contact detail the app typed from Your details gives way to today\'s; the one the person typed in this form stays', { skip }, async () => {
  const before = (field, label, value, over) => ({ field, label, value, mine: false, by: 'details', ...over });
  const ours = open(), theirs = open();
  await fill(ours, [], [before('phone', 'Phone *', '+41791111111'), before('email', 'Email *', 'old@example.test'), before('first_name', 'First name *', 'Adele')]);
  assert.deepEqual(values(ours), { first_name: 'Ada', email: 'ada@example.test', phone: '+41790000000', q1: '', q2: '' });
  await fill(theirs, [], [before('phone', 'Phone *', '+41791111111', { mine: true, by: undefined }), before('email', 'Email *', 'old@example.test')]);
  assert.deepEqual([values(theirs).phone, values(theirs).email], ['+41791111111', 'ada@example.test']);
});

test('an earlier contact value nobody recorded: another one than today\'s is not typed, today\'s is offered; the same one in another spelling stays', { skip }, async () => {
  const window = open(), before = (field, label, value) => ({ field, label, value, mine: false });
  const summary = await fill(window, [], [before('email', 'Email *', 'old@example.test'), before('phone', 'Phone *', '079 000 00 00')]);
  assert.deepEqual([values(window).email, values(window).phone], ['', '079 000 00 00']);
  assert.deepEqual([rowOf(summary, 'Email').outcome, rowOf(summary, 'Email').reason], ['left', 'proposed for you to confirm']);
});

test('their answer follows the question when the page renames its field, and never lands on another question', { skip }, async () => {
  const renamed = open(field('q9', 'Notice period')), other = open(field('q1', 'Years of experience'));
  await fill(renamed, [], [mine('q1', 'Notice period *', '2 months')]);
  await fill(other, [], [mine('q1', 'Notice period *', '2 months')]);
  assert.deepEqual([values(renamed).q9, values(other).q1], ['2 months', '']);
});

test('their choice in a menu and a radio group wins too', { skip }, async () => {
  const html = `<div class="field"><label for="s">Notice</label><select id="s" name="s" required><option value="">Pick</option><option value="2">2 months</option><option value="3">3 months</option></select></div>
    <fieldset><legend>Remote work</legend><label><input type="radio" name="r" value="y" required> Yes</label><label><input type="radio" name="r" value="n"> No</label></fieldset>`;
  const window = open(html);
  await fill(window, [kit('s', 'Notice', '3 months'), kit('radio:r', 'Remote work', 'Yes')], [mine('s', 'Notice', '2 months'), mine('r', 'Remote work', 'No')]);
  assert.equal(window.document.getElementById('s').value, '2');
  assert.equal(window.document.querySelector('[name=r]:checked')?.value, 'n');
});

test('the person\'s newer press on one question wins over what was kept, also on a field they had cleared', { skip }, async () => {
  const window = open();
  await fill(window, KIT, [gone('q2', 'Current company *')]);
  await fill(window, [{ field: 'q2', value: 'New AG', source: 'you, from Jobadabra' }], null, {});
  assert.equal(values(window).q2, 'New AG');
});

test('with nothing kept a fill types what it always did', { skip }, async () => {
  const window = open();
  await fill(window, KIT, null);
  assert.deepEqual(values(window), { first_name: 'Ada', email: 'ada@example.test', phone: '+41790000000', q1: '3 months', q2: 'Acme' });
});

test('a later step that is not showing yet takes nothing away: its empty fields and box are not read as emptied', { skip }, async () => {
  const hidden = `${field('q1', 'Notice period')}<div style="display: none">${field('q2', 'Current company')}<label><input type="checkbox" id="terms"> I agree</label></div>`;
  const window = open(hidden), cdp = { send: async (method, { expression } = {}) => (method === 'Runtime.evaluate' ? { result: { value: JSON.parse(JSON.stringify(window.eval(expression))) } } : { cookies: [] }) };
  const { snapshot } = await handoffOf(cdp), box = { key: 'terms', value: 'on', words: 'I agree', checked: true };
  assert.deepEqual(answersFromSnapshot(snapshot.fields, { includeClears: true }).map(each => each.field), ['q1']);
  assert.deepEqual(keptBoxes([box], snapshot, { byPerson: true }), [box]);
});

// Why (Codex on #5008): the fields that are theirs were taken out of the form before the phone's parts were told apart, so the number box beside a kept calling code got the whole "+41…".
test('a split phone keeps its parts when only the calling code, or only the number, is theirs', { skip }, async () => {
  const html = `<label for="c">Country Phone Code</label><div class="w"><div class="m"><input id="c" name="c" placeholder="Search"><ul role="listbox"></ul></div></div>
    <label for="n">Phone Number</label><div><input id="n" name="n" required></div>`;
  const code = open(html), number = open(html), cleared = open(html);
  await fill(code, [], [mine('c', 'Country Phone Code', '+49')]);
  await fill(number, [], [mine('n', 'Phone Number', '791111111')]);
  await fill(cleared, [], [gone('c', 'Country Phone Code')]);
  assert.equal(values(code).n, '790000000', 'the national part only');
  assert.notEqual(values(code).c, '+41', 'the saved code never takes the place of theirs');
  assert.equal(values(number).n, '791111111');
  assert.deepEqual(values(cleared), { c: '', n: '790000000' });
});

test('a full name box stays out of it when the first name beside it is theirs', { skip }, async () => {
  const window = open(field('first_name', 'First name') + field('name', 'Name'));
  const alone = open(field('first_name', 'First name') + field('name', 'Name'));
  const details = { ...DETAILS, full_name: 'Ada Tester' };
  await fill(alone, [], null, details);
  await fill(window, [], [mine('first_name', 'First name *', 'Adele')], details);
  assert.deepEqual(values(window), { ...values(alone), first_name: 'Adele' }, 'the other box gets what it gets without their edit');
});

// Why the first pass always says what is kept, an empty list too (extension/fill-tab-inputs.js theirsOf): a site that opens the next job without loading a new page still holds the last fill's list.
test('a new fill that keeps nothing forgets the last one\'s answers; a later pass of the same fill, which says nothing, does not', { skip }, async () => {
  const window = open(field('q1', 'Notice period')), box = window.document.getElementById('q1');
  const nextJob = () => { box.value = ''; for (const { name } of [...box.attributes]) if (name.startsWith('data-jobadabra')) box.removeAttribute(name); };
  await fill(window, [], [mine('q1', 'Notice period *', '2 months')]);
  nextJob();
  await window.__jobadabraExtensionFill([KIT[0]], {}, null, '', false);
  assert.equal(values(window).q1, '2 months', 'the later pass goes by the first one\'s list');
  nextJob();
  await fill(window, [KIT[0]], []);
  assert.equal(values(window).q1, '3 months', 'the next job gets its own answer');
});

// Why (Codex on #5008): the fill's stamp held 160 letters and digits of a value, so an edit after them, or of a mark, passed for the fill's own text.
test('an edit late in a long text, or of a mark, is the person\'s', { skip }, async () => {
  const letter = `Dear team, ${'I build search tools. '.repeat(12)}Regards`;
  const window = open(field('q1', 'Years of experience') + '<label for="l">Why us?</label><textarea id="l" name="l" required></textarea>');
  const read = async () => answersFromSnapshot((await handoffOf({ send: async (method, { expression } = {}) => (method === 'Runtime.evaluate' ? { result: { value: JSON.parse(JSON.stringify(window.eval(expression))) } } : { cookies: [] }) })).snapshot.fields, { includeClears: true });
  await fill(window, [kit('q1', 'Years of experience', '1.5'), kit('l', 'Why us?', letter)]);
  const filled = keptTheirs(null, await read()), untouched = keptTheirs(filled, await read(), { byPerson: true });
  assert.deepEqual(untouched.answers.map(each => [each.field, !!each.answer.mine]), [['q1', false], ['l', false]], 'our own fill is not theirs');
  window.document.getElementById('q1').value = '15'; window.document.getElementById('l').value = letter.replace('Regards', 'Best');
  const edited = keptTheirs(filled, await read(), { byPerson: true });
  assert.deepEqual(Object.fromEntries(edited.answers.map(each => [each.field, [each.answer.value, !!each.answer.mine]])), { q1: ['15', true], l: [letter.replace('Regards', 'Best'), true] });
});

// Why (Codex on #5008): a phone widget's number is typed for real after the fill (extension/flow.js __jobadabraPhoneSpot), past the person's answers.
test('a phone number that is theirs, or that they cleared, is never typed for real after the fill', { skip }, async () => {
  const html = `<label for="country">Country</label><input id="country" name="country" role="combobox" aria-haspopup="listbox"><label for="tel">Phone</label><input id="tel" name="tel" type="tel" required>`;
  for (const [kept, number] of [[null, '790000000'], [[mine('tel', 'Phone *', '+41791111111')], null], [[gone('tel', 'Phone *')], null]]) {
    const window = open(html);
    await fill(window, [], kept);
    assert.equal(window.__jobadabraPhone?.national ?? null, number, JSON.stringify(kept));
  }
});

// Why (Codex on #5008): a consent menu's answer is a kind (use: 'kind', consent: true), which the person's clear leaves as it is, and the consent setting picked it again.
test('a consent menu the person cleared stays empty, also with consents accepted', { skip }, async () => {
  const html = `<div class="field"><label for="privacy">Do you accept the privacy notice? *</label><select id="privacy" name="privacy" required><option value="">Select</option><option value="y">Yes</option><option value="n">No</option></select></div>`;
  const consent = { field: 'privacy', value: 'Yes', question: 'Do you accept the privacy notice?', use: 'kind', category: 'legal', consent: true, source: 'Claude (on the page)' };
  const picked = {};
  for (const [name, kept] of [['nothing kept', null], ['cleared', [gone('privacy', 'Do you accept the privacy notice? *')]]]) {
    const window = open(html);
    await window.__jobadabraExtensionFill([consent], DETAILS, kept ? { keptAnswers: kept } : null, '', true);
    picked[name] = window.document.getElementById('privacy').value;
  }
  assert.deepEqual(picked, { 'nothing kept': 'y', cleared: '' });
});

// Owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)"; coordinator 27: the picks "must also survive Fill it again on a closed form and be left out by every late writer".
const TOOLS = ['Excel', 'Python (pandas, NumPy)', 'Tableau'];
const tools = () => `<fieldset><legend>Tools you use</legend>${TOOLS.map((name, at) => `<label><input type="checkbox" name="tools" value="t${at}"> ${name}</label>`).join('')}</fieldset>`;
const ticked = window => [...window.document.querySelectorAll('[name=tools]')].map(box => box.checked);
// As page/tick-ask.js leaves the boxes (desktop/integration/extension/held-agreement-tick.test.mjs).
const give = (window, names) => { for (const box of window.document.querySelectorAll('[name=tools]')) { box.checked = names.includes(box.parentElement.textContent.trim()); box.dataset.jobadabraTheirs = ''; box.dataset.jobadabraGiven = `${box.checked ? 1 : 0}.100`; } };
const copyOf = async window => (await handoffOf({ send: async (method, { expression } = {}) => (method === 'Runtime.evaluate' ? { result: { value: JSON.parse(JSON.stringify(window.eval(expression))) } } : { cookies: [] }) })).snapshot;
const KIT_TOOLS = [{ field: 'group:Tools you use', question: 'Tools you use', value: 'Tableau', source: 'kit', confidence: 'high' }];

test('no later fill adds to the options the person picked, on the same page or on the form opened again; without their picks the kit answers', { skip }, async () => {
  const same = open(tools()), again = open(tools()), plain = open(tools());
  give(same, ['Excel', 'Python (pandas, NumPy)']);
  const boxes = keptBoxes([], await copyOf(same));
  assert.deepEqual(boxes.map(box => [box.checked, box.given]), [[true, '1.100'], [true, '1.100'], [false, '0.100']], 'the option left empty is a part of the answer');
  await fill(same, KIT_TOOLS, null, {});
  assert.deepEqual(ticked(same), [true, true, false]);
  await again.__jobadabraExtensionFill(KIT_TOOLS, {}, { keptBoxes: boxes }, '', false);
  assert.deepEqual(ticked(again), [true, true, false]);
  await fill(again, KIT_TOOLS, null, {});
  assert.deepEqual(ticked(again), [true, true, false], 'a later pass on the opened form too');
  // One they then took off by hand: the opened form says so too, also to the first read of the session that opened it.
  const changed = open(tools());
  await changed.__jobadabraExtensionFill([], {}, { keptBoxes: boxes.map((box, at) => (at ? box : { ...box, checked: false })) }, '', false);
  assert.deepEqual([ticked(changed), keptBoxes([], await copyOf(changed)).map(box => box.checked)], [[false, true, false], [false, true, false]]);
  await fill(plain, KIT_TOOLS, null, {});
  assert.deepEqual(ticked(plain), [false, false, true]);
});

// Why (21 Dec 2026, owner: "Yes, Ready to send (Recommended)"): a form with an answer the AI wrote now waits in Ready to send, so a restart that reopened it without the mark would have dropped "Read this first".
test('an answer the AI wrote is still marked unread on the reopened form, by the kept answers and over the kit, until the person read it', { skip }, async () => {
  const html = '<label for="l">Why us? *</label><textarea id="l" name="l" required></textarea>', window = open(html), box = window.document.getElementById('l');
  const read = async () => answersFromSnapshot((await handoffOf({ send: async (method, { expression } = {}) => (method === 'Runtime.evaluate' ? { result: { value: JSON.parse(JSON.stringify(window.eval(expression))) } } : { cookies: [] }) })).snapshot.fields, { includeClears: true });
  await fill(window, [{ field: 'l', question: 'Why us?', value: 'I like this work.', confidence: 'high', use: 'fill', category: 'written', draft: 'draft', declares: 'none' }]);
  assert.equal(box.dataset.jobadabraDraft, 'draft');
  const kept = keptTheirs(null, await read()), marks = async (answers, theirs) => { const again = open(html); await fill(again, answers, theirs); const el = again.document.getElementById('l'); return [el.value, el.dataset.jobadabraDraft]; };
  assert.deepEqual(await marks(kept.answers.map(each => each.answer), []), ['I like this work.', 'draft'], 'typed back by the answers kept');
  assert.deepEqual(await marks([kit('l', 'Why us?', 'The kit\'s own')], [{ ...theirsOf({ answers: kept.answers.map(each => ({ ...each, answer: { ...each.answer, declares: 'none' } })) })[0] }]), ['I like this work.', 'draft'], 'typed back over the kit');
  delete box.dataset.jobadabraDraft;   // Keep as is
  const checked = { ...kept, answers: kept.answers.map(each => ({ ...each, checked: true })) };
  for (const before of [kept, checked]) assert.equal(keptTheirs(before, await read(), { byPerson: true }).answers[0].answer.draft, undefined, 'read: said no more');
});

test('an earlier answer read only once, by an older build, is not typed over a kit answer that is only offered; one read twice, or the person\'s own, is', { skip }, async () => {
  const offer = [{ ...kit('q1', 'Notice period', 'No'), use: 'propose' }], earlier = { field: 'q1', label: 'Notice period *', value: 'Yes' };
  for (const [kept, shown] of [[{ ...earlier, mine: false, once: true }, ''], [{ ...earlier, mine: false }, 'Yes'], [{ ...earlier, mine: true }, 'Yes']]) {
    const window = open();
    await fill(window, offer, [kept]);
    assert.equal(values(window).q1, shown, JSON.stringify(kept));
  }
});

test('a survey option the person unticked stays unticked on the reopened form, in this pass and a later one; with nothing unticked our answer is ticked', { skip }, async () => {
  const window = await open(tools()), box = window.document.querySelectorAll('[name=tools]')[2], words = window.__jobadabraFillKit.boxWords(box);
  const keptBoxes = [{ key: 'tools', value: box.value, words, checked: false }];
  await window.__jobadabraExtensionFill(KIT_TOOLS, DETAILS, { keptAnswers: [], keptBoxes }, '', false);
  assert.deepEqual(ticked(window), [false, false, false]);
  await fill(window, KIT_TOOLS);
  assert.deepEqual(ticked(window), [false, false, false], 'a later pass');
  const other = await open(tools());
  await other.__jobadabraExtensionFill(KIT_TOOLS, DETAILS, { keptAnswers: [], keptBoxes: [] }, '', false);
  assert.deepEqual(ticked(other), [false, false, true], 'control');
});

// 22 Dec 2026, met live: the form was once read while a permit question was left for the person ('held'), so after a restart the page only offered the table's own answer.
test('the work-rights table\'s answer is typed into a field kept as left for the person; a kit\'s is only offered, and a cleared field stays cleared', { skip }, async () => {
  const table = value => [{ field: 'q2', value, source: 'Claude (on the page)', confidence: 'high', use: 'fill', computed: 'work_table' }];
  const snapshot = { field: 'q2', label: 'Current company', answer: { field: 'q2', value: 'Yes', use: 'fill', declares: 'held' } };
  const held = theirsOf({ answers: [snapshot], cleared: [] });
  const window = open();
  await fill(window, [kit('q2', 'Current company', 'No')], held);
  assert.equal(values(window).q2, '', 'the kit is only offered');
  await fill(window, table('Yes'), null);
  assert.equal(values(window).q2, 'Yes');
  const other = open();
  await fill(other, table('Yes'), [gone('q2', 'Current company *')]);
  assert.equal(values(other).q2, '');
});

// A297 (24 Dec 2026, seen live on 0.9.109, 3 of 3 tries): Use in the drawer was refused for every text box that already held our draft: the fill skips a box that is not empty.
test('A297: the person\'s Use replaces the draft that stands in the box, on a form nobody reopened; an automatic refill never does', { skip }, async () => {
  const label = 'Why us?', html = `<label for="l">${label} *</label><textarea id="l" name="l" required></textarea>${field('q1', 'Notice period')}`;
  for (const draft of ['draft', 'outline']) {
    const window = open(html), box = window.document.getElementById('l');
    await fill(window, [{ field: 'l', question: label, value: 'I like this work.', confidence: 'high', use: 'fill', category: 'written', draft, declares: 'none' }, kit('q1', 'Notice period', '3 months')]);
    assert.deepEqual([box.value, box.dataset.jobadabraDraft], ['I like this work.', draft]);
    const refill = await window.__jobadabraFillOne(label, 'Another draft.');
    assert.deepEqual([refill.ok, box.value, box.dataset.jobadabraDraft], [false, 'I like this work.', draft], 'nobody pressed Use');
    const used = await window.__jobadabraFillOne(label, 'My own words.\nIn two lines.', true);
    assert.deepEqual([used.ok, box.value, box.dataset.jobadabraDraft], [true, 'My own words.\nIn two lines.', undefined], JSON.stringify(used));
    assert.deepEqual([(await window.__jobadabraFillOne('Notice period', '2 months', true)).ok, window.document.getElementById('q1').value], [true, '2 months'], 'a one-line box too');
    await fill(window, [{ field: 'l', question: label, value: 'A later draft.', confidence: 'high', use: 'fill', category: 'written', draft, declares: 'none' }]);
    assert.equal(box.value, 'My own words.\nIn two lines.', 'a later pass leaves it');
  }
});

test('A297: a text the page does not take puts the one that stood there back, still marked as a draft', { skip }, async () => {
  const label = 'Why us?', html = `<label for="l">${label} *</label><textarea id="l" name="l" required></textarea>`;
  const pages = { 'empties it': box => { box.value = ''; }, 'cuts it': box => { box.value = box.value.slice(0, 5); }, 'calls it wrong': box => box.setAttribute('aria-invalid', 'true') };
  for (const [name, refuses] of Object.entries(pages)) {
    const window = open(html), box = window.document.getElementById('l');
    await fill(window, [{ field: 'l', question: label, value: 'I like this work.', confidence: 'high', use: 'fill', category: 'written', draft: 'draft', declares: 'none' }]);
    box.addEventListener('input', () => { box.removeAttribute('aria-invalid'); if (/own words/.test(box.value)) refuses(box); });
    const used = await window.__jobadabraFillOne(label, 'My own words.', true);
    assert.deepEqual([used.ok, used.why, box.value, box.dataset.jobadabraDraft], [false, 'not-held', 'I like this work.', 'draft'], name);
  }
});
