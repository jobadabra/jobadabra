// Guard: money, data — a form reopened after a second restart asks the AI nothing it already asked, on a page that names its fields anew at each load and names a choice its own way; what really changed is asked again.
// Why (24 Dec 2026, the owner's app.log): every restart since 23 Dec asked the AI the same questions of the reopened forms (11 to 71 s each), though "Check once, then trust" (#4933) was built. The page's saved
// answer and the answer call's record were paired by the exact field id: Ashby gives new ids at each load, and the extension writes "radio:<name>" where the saved page has "<name>".
// Loaded by unit/main/journeys.test.js. Everyone here is made up; only the AI is stood in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../lib/kept-forms.js';
import {handleExtension} from '../shared/app-core/extension.js';

const JOB = 'https://jobs.example.test/role-12', PAGE = 'https://jobs.example.test/apply/12', TAB = `${PAGE}#jobpilotto-fill=s12`;
const RIGHT = 'Are you allowed to work in Switzerland?', YEARS = 'Years of Python', AGREE = 'Do you agree to our recruitment terms?';
const table = status => ({nationality: [], rows: [{codes: ['CH'], status}]});
// The page at its nth load: the ids as the extension names them, and as the saved page holds them.
const names = load => ({years: `load${load}_years`, right: `load${load}_right`, agree: `load${load}_agree`});
const form = load => { const id = names(load); return [{field: id.years, label: YEARS, type: 'text'}, {field: `radio:${id.right}`, label: RIGHT, type: 'radio', options: ['Yes', 'No']}, {field: `radio:${id.agree}`, label: AGREE, type: 'radio', options: ['Yes', 'No']}]; };
const answer = (field, value, over) => ({field, value, use: 'fill', confidence: 'high', note: '', category: 'normal', fact: 'none', link_box: 'none', declares: 'none', source: '', ...over});

function app() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-reopen-')), isPermit = label => label === RIGHT;
  let load = 0;
  /** The app started anew and the form opened: one ask through the real route, then the page as it is read when the app goes away. -> {asked: the questions the AI got, told: the log's counts, permit}. */
  async function open({work = table('yes, freely'), search = 'Places: Zurich', years = '6', saved = `${YEARS}: 6`} = {}) {
    load += 1;
    const kept = createKeptForms(folder, {permit: isPermit}), fields = form(load), id = names(load), asked = [], told = [];
    const aiClient = {messages: {create: async request => {
      const list = JSON.parse(request.messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]);
      asked.push(...list.map(each => each.label));
      const has = field => list.some(each => each.field === field), right = `radio:${id.right}`;
      return {stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
        permit_asks: has(right) ? [{field: right, asks: 'work_right', countries: ['CH'], named: true, searched: true, waits_on: '', yes: 'Yes', no: 'No'}] : [],
        answers: [answer(id.years, '6', saved ? {fact: 'years_experience', source: saved} : {}), answer(right, 'Yes', {category: 'knockout', fact: 'work_permit'}), answer(`radio:${id.agree}`, '', {category: 'legal', use: 'propose'})].filter(each => has(each.field))})}]};
    }}};
    const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: 'Name: Ada', ANSWERS_TEXT: saved, KNOWLEDGE_TEXT: '', SEARCH_TEXT: search, WORK_TABLE: Promise.resolve(work), store: {findJob: async () => null}, isPermit,
      nightAnswers: (page, list) => kept.answersFor(page, list, JOB), onKeptChecked: (page, checked) => { kept.markChecked(page, checked, JOB); }, onAsked: (page, said) => { kept.noteAsked(page, said, JOB); }, onNightAnswers: counts => { told.push(counts); }};
    const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url: TAB, fields})}), env);
    const reply = await response.json();
    assert.equal(response.status, 200, JSON.stringify(reply));
    const permit = reply.answers.find(each => each.field === `radio:${id.right}`);
    kept.save('s12', JOB, {url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: [{id: id.years, name: id.years, type: 'text', label: YEARS, value: years, declares: 'settled'},
      ...(permit?.value && permit.use === 'fill' ? [{name: id.right, type: 'radio', label: RIGHT, value: true, shown: permit.value, declares: 'settled'}] : [])]}});
    return {asked, told: told[0], permit};
  }
  return {open};
}

test('scenario: a filled form, two restarts, new field ids each time: the AI is asked nothing again', async () => {
  const {open} = app(), first = await open();
  assert.deepEqual(first.asked, [YEARS, RIGHT, AGREE], 'positive control: the first fill asks');
  for (const restart of [1, 2, 3]) {
    const again = await open();
    assert.deepEqual([again.asked, again.permit?.value, again.permit?.use], [[], 'Yes', 'fill'], `restart ${restart}`);
  }
});

test('a guess that stands on the page is checked once, and the log says it never was; then it is trusted', async () => {
  const {open} = app();
  await open({saved: ''});
  const once = await open({saved: ''});
  assert.deepEqual([once.asked, once.told.why], [[YEARS], {never: 1}]);
  assert.deepEqual((await open({saved: ''})).asked, []);
});

test('what changed is still asked or answered anew: another value on the page, another permit, other search places', async () => {
  const value = app();
  await value.open({years: '8'});
  const changed = await value.open({years: '8'});
  assert.deepEqual([changed.asked, changed.told.why], [[YEARS], {changed: 1}], 'the page holds another number than the one that was checked');
  const permit = app();
  for (const _ of [1, 2, 3]) await permit.open();
  const now = await permit.open({work: table('no, needs sponsorship')});
  assert.deepEqual([now.asked, now.permit.value], [[], 'No'], 'the table as it is now, after any number of restarts');
  assert.deepEqual((await permit.open({search: 'Places: Berlin'})).asked, [RIGHT]);
});
