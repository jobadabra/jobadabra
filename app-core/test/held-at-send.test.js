// The form as it stood at Send wins over what the fill read, and never brings a secret in (A211).
import assert from 'node:assert/strict';
import test from 'node:test';
import {withHeld} from '../src/fill-values.js';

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
