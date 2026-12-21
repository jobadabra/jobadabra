// The owner's run of 18 Dec 2026 (via coordinator 27), registered by journeys.test.js: eight Background applications were filled, then the app restarted and closed their forms.
// Applying → the drawer said "The page is closed … Open in my browser" with no such button. Now the card says the form was closed and its row offers Fill it again, which queues
// the job again in its own mode (owner, 19 Dec 2026: "Fill it again keeps the job's mode unless its max is background"): a Full automation one goes on with its own confirmation stamp.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import {registerApplyHandlers} from '../lib/apply-handlers.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {createFormKeeper} from '../lib/kept-forms-keeper.js';
import {liveButtons, liveCard} from '../renderer/live-card.js';

test('scenario: a form closed by a restart says so, and Fill it again queues it in its own mode', async () => {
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
  assert.deepEqual(liveButtons(card).row, ['fillAgain'], 'Fill it again is its one button (Open in my browser waits in the ⋯)');
  terminals.record('nebula').background = background;
  assert.equal((await handles.get('sessionFillAgain')({}, 'nebula')).ok, true);
  assert.deepEqual(queued, [{urls: [url], mode: 'auto', batch: {chosenAt: 'c1', autoConfirmedAt: 'a1', linkedinConfirmedAt: ''}}], 'queued once, in Full automation with the job\'s own confirmation, never Settings\'');
});

test('scenario: an unconfirmed send keeps its attempt when stale Jobs and drawer controls ask to reset it', async t => {
  terminals._reset();
  t.after(() => terminals._reset());
  const handles = new Map(), url = 'https://jobs.example.test/unknown-receipt', id = 'held';
  const ipcMain = {handle: (name, fn) => handles.set(name, fn)}, storage = {settings: () => ({})};
  const noWrite = () => assert.fail('an unresolved attempt cannot be discarded');
  registerSessionHandlers({ipcMain, storage, appLog() {}, DEMO: true, review: {queueClose: noWrite}, background: () => ({cancel: noWrite})});
  registerApplyHandlers({ipcMain, storage, DEMO: true});
  terminals.startForm({id, url, company: 'Northwind'});
  const background = {mode: 'auto', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 'reserved-1'};
  terminals.record(id).background = background;

  assert.equal(liveCard(background, null, {closed: true}).kind, 'unsure');
  assert.match((await handles.get('unapplyJob')({}, url)).error, /verify the outcome/i);
  assert.match((await handles.get('sessionSkip')({}, id)).error, /check whether it went through/i);
  await assert.rejects(handles.get('sessionRemove')({}, id), /check whether it went through/i);
  assert.deepEqual(terminals.byUrl(url).background, background);
});

// Why (#5026, 21 Dec 2026): the app took a person who emptied every field for a page that had loaded again, and the next fill typed the old answers back. Real keys in a real page: integration/extension/emptied-by-hand.test.mjs.
test('scenario: every answer emptied by hand in the live view is only offered by Fill it again; after a reload, or a reset by the site, the answers come back', async t => {
  const url = 'https://jobs.example.test/three-questions', LABELS = {notice: 'Notice period', company: 'Current company', city: 'City'}, FILLED = {notice: '3 months', company: 'Acme', city: 'Bern'};
  for (const [left, byHand] of [['emptied by the person', true], ['loaded again, or reset by the site', false]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fill-again-emptied-')), item = {id: 's1', url, background: {state: 'ready_for_review'}};
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    let page = Object.entries(FILLED).map(([id, value]) => ({id, type: 'text', label: LABELS[id], value, declares: 'none'}));
    const kept = createKeptForms(dir), read = async () => ({url, snapshot: {fields: page, files: []}});
    const keeper = createFormKeeper({kept, page: async () => 'ws://held', send: async () => {}, read, readEdit: read, editMs: 1});
    await keeper.snap({...item, background: {state: 'filling'}});
    page = page.map(each => ({...each, value: '', ...(byHand ? {emptied: true} : {})}));
    await keeper.keepEdit('s1', () => item);
    const given = Object.fromEntries(kept.theirsFor(url).values.map(each => [each.field, each.cleared ? 'only offered' : each.value]));   // what the next fill of this job types before anything else
    assert.deepEqual(given, byHand ? {notice: 'only offered', company: 'only offered', city: 'only offered'} : FILLED, left);
  }
});
