// The owner's choice of 18 Dec 2026 ("Build Continue filling", then "Yes, ship it" on the render; mockup board 4), registered by journeys.test.js: a background form stopped at two questions
// it could not answer. Applying → its drawer asks both, Continue filling keeps the answers as a Needs-you answer is kept (the next answer call reads them) and fills the same form again in
// Background automation, which waits at Ready for the person's Submit. No browser, no live page, no AI call: each step is the app's own code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import * as questions from '../lib/questions.js';
import {localEnv} from '../lib/server-env.js';
import {createStorage} from '../lib/storage.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import {answerContext} from '../shared/app-core/extension.js';
import {closedQuestions, liveButtons, liveCard} from '../renderer/live-card.js';
import {turnAction} from '../renderer/pipeline-stage.js';

const SPONSOR = 'Do you require visa sponsorship to work in Germany?', NOTICE = 'What is your notice period?';

test('scenario: a form stopped at two questions is answered in its drawer, and Continue filling fills it again to wait at Ready', async () => {
  terminals._reset();
  const handles = new Map(), queued = [], url = 'https://jobs.example.test/lakeside';
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-continue-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: () => {}, storage, getWindow: () => null,
    here: path.resolve(import.meta.dirname, '..'), DEMO: false, nativeImage: {createFromPath: () => ({})}, dialog: {showMessageBox: async () => ({response: 0})},
    background: () => ({stopOne: async () => ({ok: true}), enqueue: async (jobs, mode, batch) => { queued.push({urls: jobs.map(job => job.url), mode, batch}); return {ok: true, sessions: ['next']}; }}),
    backgroundRun: async () => ({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'}),
    review: {queueClose: () => {}, tabOpen: () => undefined, delivered: async () => false, tabOf: () => '', forget: () => {}, allStates: () => []}, pipeline: {}, server: {}, claudeConsent: async () => true});
  terminals.startForm({id: 'lakeside', url, company: 'Lakeside Payments'});
  const background = {state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', mode: 'fill', readyAt: 1, pending: [SPONSOR, NOTICE, '1 more field']};
  const page = {address: 'jobs.example.test/lakeside', fields: 14, filled: 12, left: [{label: SPONSOR, x: 0, y: 0, w: 1, h: 0.1}, {label: NOTICE, x: 0, y: 0.2, w: 1, h: 0.1}]};
  // The row and the drawer: two named questions (the unnamed field is not asked), each with its own button, and Send off until none is left (owner, 23 Dec 2026), Show it in the ⋯; a closed form has Fill it again.
  assert.deepEqual(turnAction({id: 'lakeside', status: 'input', background}), ['AnswerNamed', {question: SPONSOR, count: 1}]);   // A01: the first question by name, plus how many more
  const card = liveCard(background, page, {asks: closedQuestions(background).length});
  assert.deepEqual(liveButtons(card, {window: true}), {row: ['sendLater'], menu: ['showIt', 'showWindow', 'openBrowser', 'skip']});
  // Continue filling: each answer is kept as the Needs-you queue keeps it, so this and every later answer call reads it.
  for (const [question, value] of [[SPONSOR, 'No'], [NOTICE, '1 month']]) assert.equal((await questions.remember(storage, question, value)).ok, true, question);
  const {standard} = await answerContext(localEnv(storage), url);
  for (const line of [`${SPONSOR} No`, `${NOTICE} 1 month`]) assert.ok(standard.replace(/:\s+/g, ' ').includes(line), `the answer call reads "${line}"`);
  // …then the same form is filled again in Background automation: it stops at Ready, nothing is pressed.
  terminals.record('lakeside').background = background;
  assert.equal((await handles.get('sessionFillAgain')({}, 'lakeside')).ok, true);
  assert.deepEqual(queued, [{urls: [url], mode: 'fill', batch: {chosenAt: 'c1'}}], 'queued once, as Background automation: it waits at Ready, never sends by itself');
});
