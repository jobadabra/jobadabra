// The owner's run of 18 Dec 2026 (via coordinator 27), registered by journeys.test.js: eight Background applications were filled, then the app restarted and closed their forms.
// Applying → the drawer said "The page is closed … Open in my browser" with no such button. Now the card says the form was closed and its row offers Fill it again, which queues
// the job again in Background automation (a Full automation one too), so it waits at Ready for the person's Submit.
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import {liveButtons, liveCard} from '../renderer/live-card.js';

test('scenario: a form closed by a restart says so, and Fill it again queues it to wait at Ready', async () => {
  terminals._reset();
  const handles = new Map(), queued = [];
  const url = 'https://jobs.example.test/nebula';
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: () => {}, storage: {settings: () => ({}), saveSettings: () => {}}, getWindow: () => null,
    here: path.resolve(import.meta.dirname, '..'), DEMO: false, nativeImage: {createFromPath: () => ({})}, dialog: {showMessageBox: async () => ({response: 0})},
    background: () => ({stopOne: async () => ({ok: true}), enqueue: async (jobs, mode, batch) => { queued.push({urls: jobs.map(job => job.url), mode, batch}); return {ok: true, sessions: ['next']}; }}),
    backgroundRun: async () => ({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', state: 'needs_user_handoff', reason: 'app_closed'}),
    review: {queueClose: () => {}, tabOpen: () => undefined, delivered: async () => false, tabOf: () => '', forget: () => {}, allStates: () => []}, pipeline: {}, server: {}, claudeConsent: async () => true});
  terminals.startForm({id: 'nebula', url, company: 'Example Labs'});
  const background = {state: 'needs_user_handoff', reason: 'app_closed', mode: 'auto', readyAt: 1, manualOverride: true};
  const card = liveCard(background, null);
  assert.equal(card.kind, 'closed', 'the drawer says the form was closed');
  assert.deepEqual(liveButtons(card).row, ['fillAgain', 'openBrowser'], 'Fill it again is the first button, Open in my browser beside it');
  terminals.record('nebula').background = background;
  assert.equal((await handles.get('sessionFillAgain')({}, 'nebula')).ok, true);
  assert.deepEqual(queued, [{urls: [url], mode: 'fill', batch: {chosenAt: 'c1'}}], 'queued once, as Background automation: it waits at Ready, never sends by itself');
});
