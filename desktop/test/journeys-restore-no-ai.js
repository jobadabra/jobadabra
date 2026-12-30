// A restored form whose fill meets one question never seen before while no AI can be asked (met live, 30 Dec 2026, after an update), registered by journeys.test.js.
// Plays the real answer route over the real kept forms and the extension's own second pass; only the page is stood in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fillLaterAnswers} from '../../extension/fill-tab-finish.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {handleExtension} from '../shared/app-core/extension.js';

const JOB = 'https://jobs.example.test/role-7', PAGE = 'https://jobs.example.test/apply/7', TAB = `${PAGE}#jobpilotto-fill=s7`;
const RIGHT = 'Do you have the unrestricted right to work in Switzerland?';
const FORM = [{field: 'editor', label: 'Favourite code editor', type: 'text'}, {field: 'right', label: RIGHT, type: 'combobox', options: ['Yes', 'No']}];
const NEW = {field: 'rate', label: 'Day rate', type: 'text'};
const answer = (field, value, category = 'normal') => ({field, value, use: 'fill', confidence: 'high', note: '', category, fact: 'none', link_box: 'none', declares: category === 'knockout' ? 'settled' : 'none', source: ''});
const ANSWERS = [{...answer('editor', 'Vim'), fact: 'cv'}, {...answer('right', 'Yes', 'knockout'), fact: 'work_permit'}];
// The right to work is answered by the code from the person's work table, after the AI reads what the question asks.
const READ = {field: 'right', asks: 'work_right', countries: ['CH'], named: true, searched: true, waits_on: '', yes: 'Yes', no: 'No'};
const TABLE = {nationality: [], rows: [{codes: ['CH'], status: 'yes, with a permit'}]};

/** One ask through the real route, as the extension's own call reads it: a refusal throws, with the reply beside it. */
async function ask(kept, fields, aiClient) {
  const env = {EXTENSION_TOKEN: 'fictional', ...(aiClient ? {aiClient} : {}), PROFILE_TEXT: 'Name: Ada', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: 'Places: Zurich', WORK_TABLE: Promise.resolve(TABLE), store: {findJob: async () => null},
    nightAnswers: (page, list) => kept.answersFor(page, list, JOB), onAsked: (page, said) => { kept.noteAsked(page, said, JOB); }};
  const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url: TAB, fields})}), env);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), {data});
  return data;
}

test('scenario: a form filled, the app updated, and no AI for one new question: the kept answers are typed, the person is told the AI failed, and nothing is reported as only offered', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-restore-no-ai-'));
  const aiClient = {messages: {create: async () => ({stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', permit_asks: [READ], answers: ANSWERS})}]})}};
  const first = await ask(createKeptForms(folder), FORM, aiClient);
  assert.deepEqual(first.answers.map(each => [each.value, each.use]), [['Vim', 'fill'], ['Yes', 'fill']], 'positive control: the first fill types both');
  createKeptForms(folder).save('s7', JOB, {url: PAGE, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: [{id: 'editor', name: 'editor', type: 'text', label: 'Favourite code editor', value: 'Vim'}]}});

  const kept = createKeptForms(folder), typed = {};
  globalThis.chrome = {storage: {session: {set: async () => {}, get: async () => ({})}, local: {get: async () => ({})}}, runtime: {getManifest: () => ({version: '0'}), sendMessage: async () => {}}};
  const run = {tab: {id: 1, url: TAB}, config: {clickDropdowns: false}, useAI: true, withKit: false, force: true, cacheKey: () => 'fill', later: [...FORM, NEW], kitAnswers: [], kitDrafts: [], contactFields: new Set(), debug: {errors: [], form: [...FORM, NEW]}, summary: {trace: [], filled: 0},
    offers: [{field: 'right', value: 'Yes', question: RIGHT, source: 'kit', confidence: 'low', category: 'knockout', use: 'propose'}],   // the kit's declaration: shown, never typed by itself
    onStep: () => {}, step: () => {}, useRemembered: list => list, readForm: async () => [...FORM, NEW], openQuestions: async () => ({open: []}), notClicked: () => {},
    askAnswers: () => ask(kept, [...FORM, NEW]),
    inPage: async (_tab, _func, [list]) => {
      for (const each of list) if (each.use !== 'propose') typed[each.field] = each.value;
      return {filled: list.length, trace: list.map(each => ({label: each.question, source: each.source || 'Claude (on the page)', ...(each.use === 'propose' ? {reason: 'proposed for you to confirm'} : {outcome: 'filled'})}))};
    }};
  await fillLaterAnswers(run);
  assert.deepEqual(typed, {editor: 'Vim', right: 'Yes'});
  assert.match(run.aiError, /AI is not set up/);
  assert.equal(kept.offeredAgain({pageUrl: TAB, trace: run.summary.trace}, JOB), 0);
});
