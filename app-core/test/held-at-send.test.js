// The form as it stood at Send wins over what the fill read, and never brings a secret in (A211).
import assert from 'node:assert/strict';
import test from 'node:test';
import {KEPT_CHARS, keptValue, withHeld, withoutPrivate} from '../src/fill-values.js';
import {notionExtras, runBlocks, runData} from '../src/extension-run-record.js';
import {answerProblems} from '../../tools/free-ai-eval-metrics.mjs';

const kept = {}, posted = [];
let page = [];
globalThis.chrome = {storage: {session: {get: async key => ({[key]: kept[key]}), set: async values => { Object.assign(kept, values); }}, local: {get: async () => ({workerUrl: 'http://127.0.0.1:48993', token: 'fixture'})}, sync: {get: async () => ({})}, onChanged: {addListener() {}}},
  runtime: {getURL: path => path, getManifest: () => ({version: '0'}), onMessage: {addListener() {}}}, tabs: {onRemoved: {addListener() {}}}, scripting: {executeScript: async () => [{result: page}]}};
globalThis.fetch = async (url, options = {}) => { if (options.method === 'POST' && String(url).includes('/extension/run')) posted.push(JSON.parse(options.body)); return new Response('{"ok":true}', {headers: {'content-type': 'application/json'}}); };
const {heldAtSend} = await import('../../extension/held-at-send.js');
const {keepRun} = await import('../../extension/run-row.js');
const settled = async () => { for (let turn = 0; turn < 20 && !posted.length; turn += 1) await new Promise(done => { setImmediate(done); }); };

const rows = [{label: 'Salary', value: '100', outcome: 'filled', source: 'your details'}, {label: 'Notice', outcome: 'left', source: ''}, {label: 'CV', value: 'Alex.pdf', outcome: 'filled', source: 'your CV'}];

test('an answer changed or typed by the person is the one kept; a box not read keeps the fill\'s', () => {
  const next = withHeld(rows, [{label: 'Salary', value: '120'}, {label: 'Notice', value: '1 month'}, {label: 'Referral', value: 'Sam'}]);
  assert.deepEqual(next.map(row => [row.label, row.value, row.outcome]), [['Salary', '120', 'filled'], ['Notice', '1 month', 'filled'], ['CV', 'Alex.pdf', 'filled'], ['Referral', 'Sam', 'filled']]);
});
test('a form that cleared itself loses nothing, and a password or code is never kept', () => {
  assert.deepEqual(withHeld(rows, []), rows);
  assert.deepEqual(withHeld(rows, [{label: 'Password', value: 'hunter22'}, {label: 'One-time code', value: '123456'}]), rows);
});

test('the Send of the filled page corrects that fill\'s row; another form in the same tab does not', async () => {
  await keepRun({id: 7, url: 'https://jobs.example/acme/apply'}, 'r1');
  page = [{label: 'Salary', value: '120'}];
  (await heldAtSend({id: 7, url: 'https://jobs.example/other/apply'}))();
  await settled();
  assert.deepEqual(posted, []);
  (await heldAtSend({id: 7, url: 'https://jobs.example/acme/apply#form'}))();
  await settled();
  assert.deepEqual(posted, [{update: 'r1', held: [{label: 'Salary', value: '120'}]}]);
});

test('a bank, card or ID number is never kept, by its label or its shape; a voluntary answer the person gave is only "Answered"', () => {
  const secret = ['Passport number', 'Social Security Number', 'Bank account', 'Card number', 'AHV', 'Captcha', 'Steuer-ID'].map(label => ({label, value: '7569217076985'}));
  assert.deepEqual(withHeld(rows, [...secret, {label: 'Reference', value: 'CH93 0076 2011 6238 5295 7'}]), rows);
  const asked = [{label: 'Gender', outcome: 'left'}, {label: 'Veteran status', value: 'Decline to self-identify', outcome: 'filled'}];
  const next = withHeld(asked, [{label: 'Gender', value: 'Woman'}, {label: 'Veteran status', value: 'Decline to self-identify'}, {label: 'Disability', value: 'Yes'}]);
  assert.deepEqual(next.map(row => [row.label, row.value]), [['Gender', 'Answered'], ['Veteran status', 'Decline to self-identify'], ['Disability', 'Answered']]);
  assert.equal(withHeld([], [{label: 'Do you hold a valid passport?', value: 'Yes'}])[0].value, 'Yes');
});

test('a page that never answers, or fails, ends the reading by itself and sends nothing', async () => {
  const before = posted.length;
  for (const broken of [() => new Promise(() => {}), async () => { throw new Error('the frame is gone'); }]) {
    globalThis.chrome.scripting.executeScript = broken;
    (await heldAtSend({id: 7, url: 'https://jobs.example/acme/apply'}))();
  }
  assert.equal(posted.length, before);
});

test('a long answer of their own is kept whole, up to the limit', () => {
  const long = 'I led the move. '.repeat(100).trim(), rows = withHeld([{label: 'Why us?', outcome: 'left'}], [{label: 'Why us?', value: long}]);
  assert.equal(rows[0].value, long);
  assert.equal(keptValue('Notes', 'a '.repeat(3000)).length, KEPT_CHARS);
});

test('an ID field the word list misses is kept out when the answer call named it: the row, the Send and the debug data', () => {
  const label = 'Numéro d’immatriculation fiscale', number = '1 84 12 76 451';   // the list knows no such words
  assert.equal(keptValue(label, number), number, 'the floor alone lets it through');
  const run = {private: [label], trace: [{label, outcome: 'filled'}], values: [{label, value: number}], debug: {form: [{field: 'f1', label}], answers: [{field: 'f1', value: number}]}};
  const data = runData(run);
  assert.equal(JSON.stringify(data).includes(number), false);
  assert.equal(JSON.stringify(withoutPrivate(run).debug).includes(number), false);
  assert.equal(JSON.stringify(withHeld(data.fields, [{label, value: number}], data.private)).includes(number), false);
});

test('a record too long for Notion’s column has its longest values shortened, and still parses', () => {
  const fields = Array.from({length: 90}, (_, n) => ({label: `Q${n}`, value: '"'.repeat(2000)})).concat({label: 'Name', value: 'Ada'});
  const json = notionExtras({data: {fields}}).Data.rich_text.map(part => part.text.content).join('');
  assert.ok(json.length <= 190000);
  assert.equal(JSON.parse(json).fields.at(-1).value, 'Ada');
});

test('the form eval catches an ID field the answer call did not name', () => {
  const want = {pesel: {empty: true, private: true}};
  assert.deepEqual(answerProblems({answers: [], private_fields: ['pesel']}, want), []);
  assert.deepEqual(answerProblems({answers: [], private_fields: []}, want), ['pesel: not named in private_fields']);
});

test('the Notion page’s Debug data holds no value of a field named private', () => {
  const label = 'Numer PESEL', number = '84121276451';
  const page = JSON.stringify(runBlocks({private: [label], trace: [{label, outcome: 'filled'}], debug: {form: [{field: 'f1', label}], answers: [{field: 'f1', value: number}]}}, 1));
  assert.equal(page.includes(number), false);
});

// The owner's list of private topics (31 Dec 2026), in the four languages the word match covers: the kept row says only that the question was answered.
test('an answer about a private topic is kept only as "Answered"; an ordinary one keeps its value', () => {
  const shown = labels => withHeld([], labels.map(label => ({label, value: 'Something'}))).map(row => [row.label, row.value]);
  const private_ = ['Do you have a health condition?', 'Medical history', 'Are you pregnant?', 'Gesundheitliche Einschränkungen', 'Sind Sie schwanger?', 'État de santé', 'Estado de salud',
    'Religious beliefs', 'Philosophical beliefs', 'Weltanschauung', 'Convictions philosophiques', 'Creencias filosóficas', 'Vie sexuelle', 'Sex life',
    'Political opinions', 'Politische Überzeugung', 'Opinions politiques', 'Afiliación política', 'Trade union membership', 'Are you a member of a union?', 'Gewerkschaftsmitgliedschaft', 'Êtes-vous membre d\'un syndicat ?', 'Afiliación sindical',
    'Criminal record', 'Have you ever been convicted of an offence?', 'Vorstrafen', 'Casier judiciaire', 'Antecedentes penales', 'Genetic test results', 'Genetische Daten', 'Données génétiques', 'Datos genéticos', 'Biometric data', 'Biometrische Daten', 'Données biométriques', 'Datos biométricos'];
  assert.deepEqual(shown(private_).filter(([, value]) => value !== 'Answered'), []);
  const ordinary = ['Have you worked for Union Investment before?', 'Current employer (e.g. Western Union)', 'Are you allowed to work in the European Union?', 'Experience with health insurance software', 'Experience with biometric authentication', 'Years in a genetics laboratory', 'Degree in political science', 'What is your philosophy of code review?', 'Knowledge of criminal law', 'Credit union experience', 'Salary expectation', 'Notice period'];
  assert.deepEqual(shown(ordinary).filter(([, value]) => value !== 'Something'), []);
});
