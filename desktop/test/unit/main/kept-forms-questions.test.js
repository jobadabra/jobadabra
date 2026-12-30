// Guard: data — a form restored after a restart asks the person the same questions as before: its kept answers come back, and no question appears or disappears by itself.
// Plays the real answer route (app-core/src/extension.js) over the real kept forms (lib/kept-forms.js); only the AI is stood in, with fictional answers.
import {DEMOGRAPHIC_INSTRUCTIONS} from '../../../../app-core/src/demographic-check.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {handleExtension} from '../../../shared/app-core/extension.js';

import {createAskCovered} from '../../../lib/ask-covered.js';
import {keyOf} from '../../../renderer/question-filter.js';
const JOB = 'https://jobs.example.test/role-1', PAGE = 'https://jobs.example.test/apply/1', TAB = `${PAGE}#jobpilotto-fill=s1`;
const FIELDS = [['first', 'First name'], ['years', 'Years of Python'], ['notice', 'Notice period'], ['visa', 'Do you need a visa?'], ['languages', 'Which languages do you speak?']]
  .map(([field, label]) => ({field, label, type: 'text'}));
const said = (field, value, use = 'fill') => ({field, value, use, confidence: use === 'fill' ? 'high' : 'low', note: '', category: 'normal', fact: use === 'fill' ? 'cv' : 'none', link_box: 'none', declares: 'none', source: ''});
const FIRST = [said('first', 'Ada'), said('years', '6'), said('notice', '1 month'), said('visa', 'No', 'propose')];   // languages: left out, nothing known

/** One fill through the real route. `ai`: what the AI answers. -> {open: the questions left to the person, asked: the fields the AI was asked, typed: what the page now holds}. */
async function fill(kept, ai, {url = TAB, job = JOB, notice = '1 month', more = '', touched = [], failPart = 0, fields: FORM = FIELDS, permit = null, covered = null, counts = [], noAI = false, status = 200} = {}) {
  const asked = [], judged = [], readings = [];
  let running = 0, together = 0;
  const reply = said => ({stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify(said)}]});
  const aiClient = {messages: {create: async (request, options) => {
    if (options.headers['x-jp-action'] === 'open_questions') {   // which open questions do the new lines bear on
      if (!touched) throw new Error('the AI is busy');
      const text = request.messages[0].content, ids = [...text.matchAll(/^(q\d+): (.*)$/gm)].filter(([, , label]) => touched.includes(FIELDS.find(each => each.label === label.replace(/ \[answered: .*$/, '')).field)).map(([, id]) => id);
      judged.push(text);
      const part = judged.length;
      together = Math.max(together, ++running);
      await new Promise(resolve => { setImmediate(resolve); });
      running -= 1;
      if (part === failPart) throw new Error('the AI is busy');
      return reply({touched: ids});
    }
    // The second reading of who the person is (demographic-check.js): their saved line states it.
    if (request.system === DEMOGRAPHIC_INSTRUCTIONS) {
      const {answers} = JSON.parse(request.messages[0].content);
      readings.push(...answers);
      return reply({verdicts: answers.map(each => ({id: each.id, personal: each.question !== 'First name', line: 'Survey answers: as saved', says: 'saved'}))});
    }
    const fields = JSON.parse(request.messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]).map(each => each.field);
    asked.push(...fields);
    return reply({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: ai.filter(each => fields.includes(each.field))});
  }}};
  const env = {EXTENSION_TOKEN: 'fictional', ...(noAI ? {} : {aiClient}), PROFILE_TEXT: `Name: Ada\nSurvey answers: as saved\nPython: 6 years\nNotice: ${notice}${more}`, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
    ...(covered ? {askCovered: covered} : {}), onNightAnswers: said => { counts.push(said); }, nightAnswers: (page, fields) => kept.answersFor(page, fields, job), onKeptChecked: (page, checked) => { kept.markChecked(page, checked, job); }, onAsked: (page, what) => { kept.noteAsked(page, what, job); }, ...(permit ? {isPermit: permit} : {})};
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url, fields: FORM})}), env);
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  const typed = Object.fromEntries((body.answers || []).filter(each => each.use === 'fill' && each.value).map(each => [each.field, each.value]));
  assert.equal('context' in body, false, 'what the answers rest on never leaves the app');
  return {error: body.error, asked, judged, readings, together, typed, proposed: Object.fromEntries((body.answers || []).filter(each => each.use === 'propose').map(each => [each.field, each.value])), open: FORM.map(each => each.field).filter(field => !typed[field])};
}
// The page as the hidden tab holds it when the app goes away: what was typed, the open questions empty.
const snapshot = typed => ({url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: FIELDS.map(({field, label}) => ({id: field, name: field, type: 'text', label, value: typed[field] || '', ...(typed[field] === '' ? {emptied: true} : {})}))}});   // '' = the person emptied it (live.mjs `emptied`)
async function filledThenRestarted() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-questions-')), kept = createKeptForms(folder), first = await fill(kept, FIRST);
  assert.deepEqual(first.open, ['visa', 'languages'], 'before the restart: two questions for the person');
  kept.save('s1', JOB, snapshot(first.typed));
  return {kept: createKeptForms(folder), first, folder};
}

test('a form stopped with every question still open gets the same questions and drafts back, with no AI call', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-questions-')), kept = createKeptForms(folder), drafts = [said('visa', 'No', 'propose')];
  const first = await fill(kept, drafts);
  assert.deepEqual(first.typed, {}, 'positive control: nothing was typed');
  kept.save('s1', JOB, snapshot({}));
  const again = await fill(createKeptForms(folder), [said('visa', 'Yes', 'propose')]);
  assert.deepEqual([again.asked, again.proposed, again.open], [[], first.proposed, first.open]);
  fs.rmSync(folder, {recursive: true, force: true});
});

const CHANGED = {more: '\nLanguages: English, Romanian'};

test('nothing saved changed: a restored form gets its answers back, asks the same two questions, and the AI is asked nothing', async () => {
  const {kept, first} = await filledThenRestarted(), again = await fill(kept, [...FIRST, said('languages', 'English')].map(each => (each.field === 'years' ? said('years', '', 'propose') : each)));
  assert.deepEqual([again.asked, again.judged], [[], []]);
  assert.deepEqual([again.typed, again.open], [first.typed, first.open]);
  assert.deepEqual(again.proposed, {visa: 'No'}, 'its proposal is still shown');
});

test('a changed saved detail asks again only for the open question it touches', async () => {
  const {kept} = await filledThenRestarted(), ai = [...FIRST.filter(each => each.field !== 'visa'), said('visa', 'Yes'), said('languages', 'English, Romanian')];
  const again = await fill(kept, ai, {...CHANGED, touched: ['languages']});
  assert.equal(again.judged.length, 1);
  assert.match(again.judged[0], /<new_details>\nLanguages: English, Romanian\n<\/new_details>/, 'only the new line is sent, not the whole profile');
  assert.deepEqual(again.asked, ['languages']);
  assert.deepEqual([again.open, again.typed.languages, again.proposed], [['visa'], 'English, Romanian', {visa: 'No'}]);
  const third = await fill(kept, ai, CHANGED);
  assert.deepEqual([third.asked.filter(field => field !== 'languages'), third.judged], [[], []], 'the same new line is judged once');
});

test('a new line that touches no open question changes nothing; an AI that cannot say leaves them open and is asked again next time', async () => {
  const {kept, first} = await filledThenRestarted(), busy = await fill(kept, FIRST, {...CHANGED, touched: null});
  assert.deepEqual([busy.asked, busy.open], [[], first.open]);
  const none = await fill(kept, FIRST, CHANGED);
  assert.deepEqual([none.judged.length, none.asked, none.open], [1, [], first.open]);
  assert.deepEqual((await fill(kept, FIRST, CHANGED)).judged, [], 'judged: not asked a third time');
});

// Codex and Claude on #4984, 20 Dec 2026: the request was cut at 40 lines, yet every line was kept as judged; then a replaced CV started a request per 40 pieces, all at once.
const detailsOf = text => text.match(/<new_details>\n(.*)\n<\/new_details>/s)[1].split('\n');
const CV = lines => `\n${Array.from({length: lines}, (_, i) => `Project ${i + 1} at Example`).join('\n')}\nSummary: ${'a'.repeat(295)} speaks Romanian ${'b'.repeat(400)}`;
test('a fully replaced CV of 150 lines is read whole in 2 requests, a long line too, then its questions are left alone', async () => {
  const {kept} = await filledThenRestarted(), again = await fill(kept, FIRST, {more: CV(150)}), sent = again.judged.flatMap(detailsOf);
  assert.equal(again.judged.length, 2);
  for (const said of ['Project 1 at', 'Project 150 at', 'speaks Romanian']) assert.ok(sent.some(line => line.includes(said)), said);
  assert.deepEqual((await fill(kept, FIRST, {more: CV(150)})).judged, [], 'judged once');
});

test('at most 4 requests a reopening, 2 at a time; lines past them are read the next time, not kept as judged', async () => {
  const {kept, first} = await filledThenRestarted(), again = await fill(kept, FIRST, {more: CV(500)});
  assert.deepEqual([again.judged.length, again.together, again.open], [4, 2, first.open]);
  const next = await fill(kept, FIRST, {more: CV(500)}), lines = next.judged.flatMap(detailsOf);
  assert.ok(next.judged.length <= 3 && lines.some(line => line.includes('Project 500 at')) && !lines.some(line => line.includes('Project 1 at')), 'only what was not read');
  assert.deepEqual((await fill(kept, FIRST, {more: CV(500)})).judged, []);
});

test('a part that gets no answer is asked again alone; what the others said is kept', async () => {
  const {kept} = await filledThenRestarted(), more = CV(150), again = await fill(kept, [...FIRST, said('languages', 'Romanian')], {more, touched: ['languages'], failPart: 2});
  assert.deepEqual([again.judged.length, again.asked], [2, ['languages']], 'the part that answered still counts');
  const next = await fill(kept, FIRST, {more});
  assert.deepEqual([next.judged.length, next.judged[0].includes('visa'), detailsOf(next.judged[0]).some(line => line.startsWith('Project 1 at'))], [1, true, false]);
});

test('a value the first fill never checked is still checked once: the owner\'s "Re-check dates/numbers" stays', async () => {
  const {kept, first} = await filledThenRestarted();
  kept.save('s1', JOB, snapshot({...first.typed, years: '7'}));   // typed by hand on the held form
  assert.deepEqual((await fill(kept, FIRST)).asked, ['years']);
});

test('what was cleared on the page is proposed, never typed again by itself', async () => {
  const {kept, first} = await filledThenRestarted();
  kept.save('s1', JOB, snapshot({...first.typed, notice: ''}));
  const again = await fill(kept, FIRST);
  assert.deepEqual([again.asked, again.typed.notice, again.proposed.notice], [[], undefined, '1 month']);
});

test('the record is one job\'s and one session\'s, holds no saved line, and goes with the form', async () => {
  const {kept, folder} = await filledThenRestarted(), file = path.join(folder, 'questions', 's1.json');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Python: 6 years|Name: Ada/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(kept.answersFor(TAB, FIELDS, 'https://jobs.example.test/role-2'), null, 'another job on the same form gets nothing');
  kept.forget('s1');
  assert.equal(fs.existsSync(file), false);
});

test('a tab that lost its session mark gets nothing kept, the job named or not: a restore always opens the marked address', async () => {
  const {kept} = await filledThenRestarted();
  assert.ok(kept.answersFor(TAB, FIELDS, JOB), 'control: the marked tab');
  assert.equal(kept.answersFor(PAGE, FIELDS, JOB), null);
  assert.equal(kept.answersFor(PAGE, FIELDS), null);
});

// Why (A80b, 21 Dec 2026, met live): six survey questions filled from the saved answers came back as "proposed for you to confirm" after an update: an answer of ours that was not in the saved page was taken for one the person had cleared.
const SURVEY = [{field: 'first', label: 'First name', type: 'text'}, {field: 'radio:age', label: 'What is your age?', type: 'radio', options: ['20-29', '30-39']},
  {field: 'group:comm', label: 'Which communities do you belong to?', type: 'checkbox-group', multiple: true, options: ['Veteran', 'None of the above']}, {field: 'terms', label: 'I agree to the terms', type: 'checkbox'}];
const survey = (declares = 'none') => [said('first', 'Ada'), {...said('radio:age', '30-39'), category: 'demographic', declares}, {...said('group:comm', 'None of the above'), category: 'demographic', declares}];
const surveyPage = typed => ({url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: [{id: 'first', name: 'first', type: 'text', label: 'First name', value: 'Ada'},
  {id: 'a1', name: 'age', type: 'radio', label: 'What is your age?', value: typed, shown: '30-39'}, {id: 'c1', name: 'comm', type: 'checkbox', label: 'None of the above', value: typed}]}});
async function surveyAgain(typed, declares, placeless) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-survey-')), kept = createKeptForms(folder), first = await fill(kept, survey(declares), {fields: SURVEY});
  assert.deepEqual(Object.keys(first.typed), ['first', 'radio:age', 'group:comm'], 'control: the first fill typed all three');
  kept.save('s1', JOB, surveyPage(typed));
  return {first, kept: createKeptForms(folder, {permit: placeless}), folder};
}
for (const [when, typed] of [['on the page', true], ['not on the page yet', false]]) for (const declares of ['none', undefined]) {
  test(`saved survey answers ${when} at a restart are filled again, not only offered (the AI ${declares ? 'judged them ordinary' : 'left that word out'})`, async () => {
    const {first, kept} = await surveyAgain(typed, declares), again = await fill(kept, survey(declares), {fields: SURVEY});
    assert.deepEqual([again.typed, again.proposed], [first.typed, {}]);
    assert.deepEqual(again.asked, [], 'an answer already checked is not asked again');
    assert.deepEqual(again.readings, [], 'nor read again: its saved line is still there');
  });
}

test('an agreement that is not on the saved page is never filled again by itself', async () => {
  const {kept} = await surveyAgain(true, 'none');
  for (const category of ['legal', 'consent']) {
    kept.noteAsked(TAB, {asked: [{field: 'terms', label: 'I agree to the terms', answer: {...said('terms', 'checked'), category, declares: 'settled'}}], facts: []}, JOB);
    assert.equal((await fill(kept, survey(), {fields: SURVEY})).typed.terms, undefined, category);
  }
});

test('a permit answer that names no place and is not on the saved page is asked again, never typed from the record', async () => {
  const label = 'Do you have work authorization in that country?', asked = [{field: 'permit', label}], {kept} = await surveyAgain(true, 'none', text => text === label);
  kept.noteAsked(TAB, {asked: [{field: 'permit', label, answer: {...said('permit', 'No'), category: 'knockout', declares: 'settled'}}], facts: []}, JOB);
  const found = kept.answersFor(TAB, asked, JOB);
  assert.deepEqual([found.open, found.rest.map(each => each.field)], [[], ['permit']]);
});

test('a fill that only offers our own earlier answers is counted (the live bug), a right offer is not', async () => {
  const {kept} = await surveyAgain(true, 'none'), row = (label, over) => ({label, outcome: 'left', reason: 'proposed for you to confirm', ...over}), run = (...trace) => ({pageUrl: TAB, trace});
  const age = row('What is your age?'), group = row('Which communities do you belong to?', {multiple: true});
  assert.equal(kept.offeredAgain(run(age, group), JOB), 2);
  assert.equal(kept.offeredAgain(run(row('Expected salary'), {...age, outcome: 'filled', reason: ''}), JOB), 0, 'the AI only ever proposed it, or it was filled');
  kept.save('s1', JOB, {...surveyPage(true), snapshot: {...surveyPage(true).snapshot, boxes: [{key: 'c1', value: 'on', words: 'None of the above', checked: false}], seen: ['c1']}}, {byPerson: true});
  assert.equal(kept.offeredAgain(run(group), JOB), 0, 'they unticked it');
  assert.equal(createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'kept-none-'))).offeredAgain(run(age), JOB), 0, 'a first fill');
});

test('a field cleared by hand before any read held its answer stays cleared after a crash', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-clear-')), kept = createKeptForms(folder);
  await fill(kept, FIRST);
  kept.save('s1', JOB, snapshot({}));   // read while still empty: the fill's answer was never seen in the page
  // Why (Codex on #5102): this read changes nothing but the mark that the person cleared it, and it was thrown away as "no change".
  assert.ok(kept.saveEdit('s1', snapshot({first: ''}), kept.savedAt('s1')), 'the clear reaches the disk');
  assert.equal((await fill(createKeptForms(folder), FIRST)).typed.first, undefined, 'and the answer is not typed again');
  assert.equal(kept.saveEdit('s1', snapshot({first: ''}), kept.savedAt('s1')), null, 'the same read again writes nothing');
});

// A157, 22 Dec 2026 (met live on 0.9.89, Nebius): a sponsorship question left open stayed open after every restart, because only a changed saved LINE asks an open question again and the
// work table (Nationality and the zones) is not one: saving a permit never reached it. A permit or sponsorship question is never kept open: it is asked again, and the code answers it from the table.
test('a permit or sponsorship question left open is asked again after a restart, though no saved line changed', async () => {
  const {kept} = await filledThenRestarted(), permit = label => label === 'Do you need a visa?';
  const again = await fill(kept, [...FIRST.filter(each => each.field !== 'visa'), said('visa', 'No', 'propose')], {permit});
  assert.deepEqual(again.judged, [], 'no AI call about which lines changed');
  assert.deepEqual(again.asked, ['visa'], 'the permit question goes back to the answer call; the other open question stays as it was');
});

// A161 (22 Dec 2026, met live): a question a saved answer covers stayed open after every restart, because only a changed saved line asked it again.
const settingsWith = labels => ({settings: () => ({questionVerdicts: Object.fromEntries(labels.map(label => [keyOf(label), {reuse: 'reusable', covered_by: label}]))})});

test('a question a saved answer covers is asked again after a restart, once, and the others stay as they were', async () => {
  const {kept} = await filledThenRestarted(), covered = createAskCovered(settingsWith(['Which languages do you speak?'])), counts = [];
  const still = [...FIRST];   // the AI leaves it empty again
  const again = await fill(kept, still, {covered, counts});
  assert.deepEqual(again.judged, [], 'no AI call about which lines changed');
  assert.deepEqual([...new Set(again.asked)], ['languages']);   // the answer call itself reads a left-out field a second time
  assert.deepEqual(counts.at(-1).coveredIds, ['languages'], 'the log says which question was asked again');
  assert.deepEqual(counts.at(-1).openIds, ['visa'], 'and which stayed open');
  assert.deepEqual((await fill(kept, still, {covered})).asked, [], 'once per run: the next check asks nothing');
});

test('the covered answer the AI then gives is typed', async () => {
  const {kept} = await filledThenRestarted(), covered = createAskCovered(settingsWith(['Which languages do you speak?']));
  const again = await fill(kept, [...FIRST, said('languages', 'English')], {covered});
  assert.equal(again.typed.languages, 'English');
});

test('a covered question the person emptied stays theirs', async () => {
  const {kept, first} = await filledThenRestarted(), covered = createAskCovered(settingsWith(['Years of Python']));
  kept.save('s1', JOB, snapshot({...first.typed, years: ''}), {byPerson: true});
  assert.equal((await fill(kept, FIRST, {covered})).asked.includes('years'), false);
});

test('with no saved answer covering it, a question stays open as before', async () => {
  const {kept} = await filledThenRestarted();
  assert.deepEqual((await fill(kept, FIRST, {covered: createAskCovered(settingsWith([]))})).asked, []);
});

// 30 Dec 2026, met live after an update: one question never seen before needed the AI, none was set up, and the whole restore was thrown away. The extension then only offered, from the kit,
// an answer the person's own saved lines had typed before the restart, and the app reported a form that started empty.
for (const [what, how] of [['no AI is set up', {noAI: true, status: 503}], ['the AI does not answer', {status: 502}]]) {
  test(`a question never seen before, and ${what}: the kept answers still come back, the new one stays open, and the failure is still said`, async () => {
    const {kept, first} = await filledThenRestarted();
    const broken = how.noAI ? FIRST : new Proxy(FIRST, {get: () => () => { throw new Error('the AI is busy'); }});
    const again = await fill(kept, broken, {...how, fields: [...FIELDS, {field: 'rate', label: 'Day rate', type: 'text'}]});
    assert.ok(again.error, 'the person is still told the AI did not answer');
    assert.deepEqual(again.typed, first.typed);
    assert.deepEqual(again.proposed, {visa: 'No'});
    assert.ok(again.open.includes('rate'));
  });
}
