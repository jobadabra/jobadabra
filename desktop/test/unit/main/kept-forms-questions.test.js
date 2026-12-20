// Guard: data — a form restored after a restart asks the person the same questions as before: its kept answers come back, and no question appears or disappears by itself.
// Plays the real answer route (app-core/src/extension.js) over the real kept forms (lib/kept-forms.js); only the AI is stood in, with fictional answers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {handleExtension} from '../../../shared/app-core/extension.js';

const JOB = 'https://jobs.example.test/role-1', PAGE = 'https://jobs.example.test/apply/1', TAB = `${PAGE}#jobpilotto-fill=s1`;
const FIELDS = [['first', 'First name'], ['years', 'Years of Python'], ['notice', 'Notice period'], ['visa', 'Do you need a visa?'], ['languages', 'Which languages do you speak?']]
  .map(([field, label]) => ({field, label, type: 'text'}));
const said = (field, value, use = 'fill') => ({field, value, use, confidence: use === 'fill' ? 'high' : 'low', note: '', category: 'normal', fact: use === 'fill' ? 'cv' : 'none', link_box: 'none'});
const FIRST = [said('first', 'Ada'), said('years', '6'), said('notice', '1 month'), said('visa', 'No', 'propose')];   // languages: left out, nothing known

/** One fill through the real route. `ai`: what the AI answers. -> {open: the questions left to the person, asked: the fields the AI was asked, typed: what the page now holds}. */
async function fill(kept, ai, {url = TAB, job = JOB, notice = '1 month', more = '', touched = []} = {}) {
  const asked = [], judged = [];
  const reply = said => ({stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify(said)}]});
  const aiClient = {messages: {create: async (request, options) => {
    if (options.headers['x-jp-action'] === 'open_questions') {   // which open questions do the new lines bear on
      if (!touched) throw new Error('the AI is busy');
      const text = request.messages[0].content, ids = [...text.matchAll(/^(q\d+): (.*)$/gm)].filter(([, , label]) => touched.includes(FIELDS.find(each => each.label === label).field)).map(([, id]) => id);
      judged.push(text);
      return reply({touched: ids});
    }
    const fields = JSON.parse(request.messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]).map(each => each.field);
    asked.push(...fields);
    return reply({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: ai.filter(each => fields.includes(each.field))});
  }}};
  const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: `Name: Ada\nPython: 6 years\nNotice: ${notice}${more}`, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
    nightAnswers: (page, fields) => kept.answersFor(page, fields, job), onKeptChecked: (page, checked) => { kept.markChecked(page, checked, job); }, onAsked: (page, what) => { kept.noteAsked(page, what, job); }};
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url, fields: FIELDS})}), env);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  const typed = Object.fromEntries(body.answers.filter(each => each.use === 'fill' && each.value).map(each => [each.field, each.value]));
  assert.equal('context' in body, false, 'what the answers rest on never leaves the app');
  return {asked, judged, typed, proposed: Object.fromEntries(body.answers.filter(each => each.use === 'propose').map(each => [each.field, each.value])), open: FIELDS.map(each => each.field).filter(field => !typed[field])};
}
// The page as the hidden tab holds it when the app goes away: what was typed, the open questions empty.
const snapshot = typed => ({url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: FIELDS.map(({field, label}) => ({id: field, name: field, type: 'text', label, value: typed[field] || ''}))}});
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

// Codex on #4984, 20 Dec 2026: the request was cut at 40 lines of 300 characters, yet every line was kept as judged.
test('a large update is judged whole, past 40 lines and past 300 characters of one, before its questions are left alone', async () => {
  const {kept} = await filledThenRestarted(), more = `\n${Array.from({length: 45}, (_, i) => `Project ${i + 1}`).join('\n')}\nSummary: ${'a'.repeat(700)} speaks Romanian`;
  const again = await fill(kept, FIRST, {more}), sent = again.judged.join('\n');
  for (const said of ['Project 1\n', 'Project 45', 'speaks Romanian']) assert.ok(sent.includes(said), said);
  assert.ok(again.judged.every(text => text.match(/<new_details>\n(.*)\n<\/new_details>/s)[1].split('\n').length <= 40), 'in parts');
  assert.deepEqual((await fill(kept, FIRST, {more})).judged, [], 'judged once');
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
