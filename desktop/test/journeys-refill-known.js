// Guard: safety, money — a form filled again after it was closed asks no AI for what it already knew, asks the person nothing about their own answers, and gives a right-to-work answer only from what the person's table says now.
// Owner, 23 Dec 2026 (the refill fix, "Both problems"). Seen live at an update (0.9.104 to 0.9.105): the answers put back into kept forms were judged as new ones, and the work permit question was asked again after the restart.
// Plays fill, close, refill through the real answer route (app-core), the real kept forms (lib/kept-forms.js) and the extension's own second pass (extension/fill-tab-finish.js); only the AI and the page are stood in. Everyone here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {recorded} from '../../extension/answer-chain.js';
import {fillLaterAnswers} from '../../extension/fill-tab-finish.js';
import {resolveFillAnswers} from '../../extension/fill-tab-inputs.js';
import {createKeptForms} from '../lib/kept-forms.js';
import * as learnings from '../lib/learnings.js';
import {createStorage} from '../lib/storage.js';
import {handleExtension} from '../shared/app-core/extension.js';

const JOB = 'https://jobs.example.test/role-9', PAGE = 'https://jobs.example.test/apply/9', TAB = `${PAGE}#jobpilotto-fill=s9`;
const RIGHT = 'Are you allowed to work in Switzerland?';
const FORM = [{field: 'editor', label: 'Favourite code editor', type: 'text'}, {field: 'team', label: 'Largest team led', type: 'text'}, {field: 'permit', label: RIGHT, type: 'radio', options: ['Yes', 'No']}];
const plain = (field, value) => ({field, value, use: 'fill', confidence: 'high', note: '', category: 'normal', fact: 'none', link_box: 'none', declares: 'none', source: ''});
const PERMIT = {...plain('permit', 'Yes'), category: 'knockout', fact: 'work_permit'};
const READ = {field: 'permit', asks: 'work_right', countries: ['CH'], named: true, searched: true, waits_on: '', yes: 'Yes', no: 'No'};
const table = (status, code = 'CH') => ({nationality: [], rows: [{codes: [code], status}]});
const folderOf = name => fs.mkdtempSync(path.join(os.tmpdir(), name));
const open = folder => createKeptForms(folder, {permit: label => label === RIGHT});   // each call is the app started anew

/** One ask of the form through the real route. -> {reply, asked: the fields the AI was asked}. */
async function ask(kept, {answers, work = table('yes, with a permit'), search = 'Places: Zurich', reads = [READ], fields = FORM} = {}) {
  const asked = [];
  const aiClient = {messages: {create: async request => {
    const list = JSON.parse(request.messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]).map(each => each.field);
    asked.push(...list);
    return {stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
      permit_asks: reads.filter(each => list.includes(each.field)), answers: answers.filter(each => list.includes(each.field))})}]};
  }}};
  const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: 'Name: Ada', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: search, WORK_TABLE: Promise.resolve(work), store: {findJob: async () => null}, isPermit: label => label === RIGHT,
    nightAnswers: (page, list) => kept.answersFor(page, list, JOB), onKeptChecked: (page, checked) => { kept.markChecked(page, checked, JOB); }, onAsked: (page, said) => { kept.noteAsked(page, said, JOB); }};
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url: TAB, fields})}), env);
  const reply = await response.json();
  assert.equal(response.status, 200, JSON.stringify(reply));
  return {reply, asked, permit: reply.answers.find(each => each.field === 'permit')};
}
/** The reply typed by the extension's own second pass. -> the run the app hears about. */
async function typed(reply) {
  globalThis.chrome = {storage: {session: {set: async () => {}, get: async () => ({})}, local: {get: async () => ({})}}, runtime: {getManifest: () => ({version: '0'}), sendMessage: async () => {}}};
  const run = {tab: {id: 1, url: TAB}, config: {clickDropdowns: false}, useAI: true, withKit: false, force: true, cacheKey: () => 'fill', later: FORM, pendingAI: Promise.resolve(reply), kitAnswers: [], me: {}, debug: {form: FORM, answers: [], errors: []}, summary: {trace: []},
    onStep: () => {}, step: () => {}, askAnswers: async () => reply, useRemembered: list => list, readForm: async () => FORM, openQuestions: async () => ({open: FORM}), notClicked: () => {},
    inPage: async (_tab, _func, [list]) => ({filled: list.length, trace: list.map(each => ({label: each.question, outcome: 'filled', source: each.source}))})};
  await fillLaterAnswers(run);
  assert.deepEqual(run.debug.errors, []);
  return {trace: run.summary.trace, debug: run.debug};
}
/** What the app asks its AI to judge after a fill. -> the labels. */
async function judged(run) {
  const storage = createStorage(folderOf('jp-refill-learn-'), {encrypt: v => v, decrypt: v => v}), asked = [];
  storage.saveSettings({store: 'sqlite', telemetry: false});
  const client = {messages: {create: async request => { asked.push(...JSON.parse(String(request.messages[0].content).split('<answers>\n')[1].split('\n</answers>')[0]).map(each => each.label)); return {content: [{type: 'text', text: '{"verdicts": []}'}]}; }}};
  await learnings.learn(storage, {answers: learnings.fromFill(run), client});
  return asked;
}
// The page as it is read when the app goes away.
const close = (kept, values, {byPerson = false} = {}) => kept.save('s9', JOB, {url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: FORM.map(({field, label, type}) => (type === 'radio'
  ? {name: field, type, label, value: true, shown: values[field], declares: 'settled'} : {id: field, name: field, type, label, value: values[field], declares: 'settled'})).filter(each => each.shown || each.value !== undefined && each.type !== 'radio')}}, {byPerson});

test('scenario: a form filled, closed and filled again: its own answers come back as saved ones, and none is judged as something new', async () => {
  const folder = folderOf('jp-refill-'), kept = open(folder), answers = [plain('editor', 'Vim'), plain('team', '6 people'), PERMIT];
  const first = await ask(kept, {answers}), run = await typed(first.reply);
  assert.deepEqual((await judged(run)).slice(0, 2), ['Favourite code editor', 'Largest team led'], 'positive control: a first fill\'s answers are judged');
  close(kept, {editor: 'Vim', team: '6 people', permit: 'Yes'});
  const again = await typed((await ask(open(folder), {answers})).reply);
  assert.equal(again.debug.answers.find(each => each.field === 'editor').value, 'Vim', 'the refill typed it');
  assert.deepEqual(await judged(again), [], 'nothing new was said by anyone');
});

test('scenario: a question the refill met for the first time is still judged', async () => {
  const folder = folderOf('jp-refill-'), kept = open(folder);
  await ask(kept, {answers: [plain('editor', 'Vim')], fields: [FORM[0]]});
  close(kept, {editor: 'Vim'});
  assert.deepEqual(await judged(await typed((await ask(open(folder), {answers: [plain('editor', 'Emacs'), plain('team', '6 people')], fields: FORM.slice(0, 2)})).reply)), ['Largest team led']);
});

test('scenario: a reply kept while the form waited for "Fill anyway": its new answers are judged, the ones given back from an earlier fill are not', async () => {
  const ai = {eligible: true, kept_fields: ['editor'], answers: [plain('editor', 'Vim'), plain('team', '6 people')]}, entry = {url: PAGE, ai, test: false, asked: FORM.map(each => each.field)};
  globalThis.chrome = {storage: {session: {get: async key => ({[key]: entry})}, local: {get: async () => ({})}}, runtime: {getManifest: () => ({version: '0'}), sendMessage: async () => {}}};
  const run = {tab: {id: 1, url: TAB}, config: {}, useAI: true, withKit: false, reuse: true, force: true, answers: [], later: [], me: {}, debug: {errors: []}, step: () => {}, inPage: async () => null,
    readForm: async () => FORM, openQuestions: async () => ({fromKit: new Map(), contact: [], open: FORM}), askAnswers: async () => { throw new Error('the kept reply is used'); }};
  await resolveFillAnswers(run);
  const label = field => FORM.find(each => each.field === field).label;
  const answers = run.answers.map(each => recorded({...each, question: label(each.field)}));
  assert.deepEqual(await judged({trace: answers.map(each => ({label: each.question, outcome: 'filled'})), debug: {form: FORM, answers}}), ['Largest team led']);
});

test('scenario: the permit question answered once, the app started again, the form opened again: the table answers it and no AI is asked', async () => {
  const folder = folderOf('jp-permit-'), answers = [plain('editor', 'Vim'), plain('team', 'six people'), PERMIT];
  const first = await ask(open(folder), {answers});
  assert.deepEqual([first.permit.value, first.permit.computed, first.asked.includes('permit')], ['Yes', 'work_table', true], 'positive control: the first fill asks, the table answers');
  close(open(folder), {editor: 'Vim', team: 'six people', permit: 'Yes'});
  const again = await ask(open(folder), {answers});
  assert.deepEqual([again.asked, again.permit.value, again.permit.use], [[], 'Yes', 'fill']);
  assert.equal('permit_read' in again.permit || 'permit_read' in first.permit, false, 'how the question was read stays in the app');
  assert.deepEqual((await ask(open(folder), {answers})).asked, [], 'nor at the next restart');
});

test('the person answers it in Your details after the fill left it open: opened again, the table answers it and no AI is asked', async () => {
  const folder = folderOf('jp-permit-'), answers = [plain('editor', 'Vim'), plain('team', 'six people'), PERMIT];
  const first = await ask(open(folder), {answers, work: table('')});
  assert.notEqual(first.permit?.use, 'fill', 'positive control: with nothing saved it is the person\'s');
  close(open(folder), {editor: 'Vim', team: 'six people'});
  const again = await ask(open(folder), {answers, work: table('yes, freely')});
  assert.deepEqual([again.asked, again.permit.value, again.permit.use], [[], 'Yes', 'fill']);
});

test('never a guess: a changed permit gives the new answer, and other search places, an emptied row or another country\'s row bring back no old answer', async () => {
  const answers = [plain('editor', 'Vim'), plain('team', 'six people'), PERMIT], filled = {editor: 'Vim', team: 'six people', permit: 'Yes'};
  const reopened = async (now, over = {}) => { const folder = folderOf('jp-permit-'); await ask(open(folder), {answers}); close(open(folder), filled); return ask(open(folder), {answers, ...now, ...over}); };
  const changed = await reopened({work: table('no, needs sponsorship')});
  assert.deepEqual([changed.asked, changed.permit.value], [[], 'No'], 'the table as it is now, not the answer of before');
  assert.deepEqual((await reopened({search: 'Places: Berlin'})).asked, ['permit'], 'a permit counts only where the person searches: the question is read again');
  for (const work of [table(''), table('yes, freely', 'DE')]) {
    const gone = await reopened({work});
    assert.deepEqual([gone.asked, gone.permit.use === 'fill' && gone.permit.value !== ''], [['permit'], false]);
  }
});

test('the person\'s own answer on the form stays theirs, whatever the table says', async () => {
  const folder = folderOf('jp-permit-'), answers = [plain('editor', 'Vim'), plain('team', 'six people'), PERMIT], kept = open(folder);
  await ask(kept, {answers});
  close(kept, {editor: 'Vim', team: 'six people', permit: 'Yes'});
  assert.equal(kept.answerMine('s9', RIGHT, 'No'), true);
  const again = await ask(open(folder), {answers});
  assert.deepEqual([again.asked, again.permit.value], [[], 'No']);
  assert.deepEqual(await judged(await typed(again.reply)), [], 'and it is not judged as a guess of ours');
});
