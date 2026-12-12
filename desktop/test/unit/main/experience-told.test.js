// Guard: data — "Tell the AI what you have done" (Profile → Experience; owner, 12 Dec 2026) through the real handlers (lib/experience-handlers.js): reading saves nothing, saving
// joins "Added by you", and the main CV file is never edited.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {readAdded} from '../../../lib/experience-added.js';
import {registerExperienceHandlers} from '../../../lib/experience-handlers.js';
import {createStorage} from '../../../lib/storage.js';
import {checkFacts, newFacts} from '../../../lib/tailor-request.js';

const CV = {name: 'Ada Example', summary: 'SRE.', skills: 'AWS', education: [], jobs: [{company: 'Acme', roles: [{title: 'SRE', period: '2024', bullets: ['Ran incidents.']}]}]};

function app({cv = true} = {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-told-')), {encrypt: v => v, decrypt: v => v}), handlers = {};
  fs.mkdirSync(storage.path('cv'), {recursive: true});
  if (cv) fs.writeFileSync(path.join(storage.path('cv'), 'cv.json'), JSON.stringify(CV));
  registerExperienceHandlers({DEMO: false, storage, shell: {}, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => { handlers[name] = (...args) => run(null, ...args); }}});
  return {storage, handlers, file: path.join(storage.path('cv'), 'cv.json')};
}

test('the lines the person kept join Experience; the main CV file stays as it is', () => {
  const {storage, handlers, file} = app(), before = fs.readFileSync(file, 'utf8');
  const answer = handlers.experienceSaveFacts([{kind: 'bullet', text: 'Ran on-call.', job: 0, role: 0}, {kind: 'skill', text: 'Go', job: -1, role: -1}]);
  assert.equal(answer.ok, true);
  assert.deepEqual(readAdded(storage).map(item => item.text), ['Ran on-call.', 'Go']);
  assert.ok(answer.roles[0].bullets.some(bullet => bullet.text === 'Ran on-call.'), 'the page shows it under its job at once');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('I know this adds the technology; No adds nothing; without a CV nothing is saved', () => {
  const {storage, handlers} = app();
  assert.equal(handlers.experienceAnswer('Kafka', true).ok, true);
  assert.equal(handlers.experienceAnswer('Azure', false).ok, true);
  assert.deepEqual(readAdded(storage).map(item => item.text), ['Kafka']);
  assert.equal(app({cv: false}).handlers.experienceSaveFacts([{kind: 'skill', text: 'Go'}]).ok, false);
});

test('a person telling their history gets up to 25 lines and their own instructions; a tailoring request keeps 5', async () => {
  const facts = Array.from({length: 30}, (_, at) => ({kind: 'skill', text: `Tool ${String.fromCharCode(65 + at)}`, job: -1, role: -1})), asked = [];
  const client = {messages: {create: async request => { asked.push(request.system); return {usage: {}, content: [{type: 'text', text: JSON.stringify({facts})}]}; }}};
  assert.equal((await newFacts('tools', {cv: CV, client, about: 'told'})).facts.length, 25);
  assert.equal((await newFacts('tools', {cv: CV, client})).facts.length, 5);
  assert.notEqual(asked[0], asked[1]);
  assert.equal(checkFacts({facts}, 'tools', CV).length, 5);
});

test('one line that cannot be saved is named; the lines around it are saved (Gitar, #4634)', () => {
  const {storage, handlers} = app(), gone = {kind: 'bullet', text: 'Led a team.', job: 7, role: 0};
  const answer = handlers.experienceSaveFacts([{kind: 'skill', text: 'Go'}, gone, {kind: 'skill', text: 'Kafka'}]);
  assert.deepEqual(readAdded(storage).map(item => item.text), ['Go', 'Kafka']);
  assert.deepEqual(answer.failed.map(each => each.fact), [gone]);
  assert.match(answer.failed[0].error, /not in your main CV/);
});
