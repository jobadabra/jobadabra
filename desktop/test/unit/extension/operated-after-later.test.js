// A control is reported as "no answer" only if it still had none after the answers on their way arrived: the first pass runs before them.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fillLaterAnswers} from '../../../../extension/fill-tab-finish.js';

const FORM = [{field: 'q', label: 'Are you over the age of 18?', type: 'radio', options: ['Yes', 'No']}];
const NONE = {kind: 'toggle-group', fp: 'abcd1234', ok: false, why: 'no_answer'};
const MENU = {kind: 'custom-select', fp: 'efgh5678', ok: true, why: ''};

/** The second pass as the extension runs it; `left` is what its operators report. */
async function reported(left) {
  globalThis.chrome = {storage: {session: {set: async () => {}, get: async () => ({})}, local: {get: async () => ({})}}, runtime: {getManifest: () => ({version: '0'}), sendMessage: async () => {}}};
  const reply = {eligible: true, answers: [{field: 'q', value: 'Yes', use: 'fill', confidence: 'high'}]};
  const run = {tab: {id: 1, url: 'https://jobs.example.test/apply'}, config: {clickDropdowns: false}, useAI: true, withKit: false, force: true, cacheKey: () => 'fill', later: FORM, pendingAI: Promise.resolve(reply), kitAnswers: [], me: {},
    debug: {form: FORM, answers: [], errors: []}, summary: {filled: 0, trace: [], todo: [], operated: [NONE, MENU]}, onStep: () => {}, step: () => {}, askAnswers: async () => reply, useRemembered: list => list,
    readForm: async () => FORM, openQuestions: async () => ({open: FORM}), notClicked: () => {}, inPage: async () => ({filled: 1, trace: [], operated: left})};
  await fillLaterAnswers(run);
  assert.deepEqual(run.debug.errors, []);
  return run.summary.operated;
}

test('a Yes/No the later answers filled is not reported as having none', async () => {
  assert.deepEqual(await reported([]), [MENU]);
});

test('a control still without an answer after them is reported, once', async () => {
  assert.deepEqual(await reported([NONE]), [MENU, NONE]);
});
