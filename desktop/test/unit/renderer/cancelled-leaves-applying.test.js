// Cancel, one or all: the job leaves Applying at once and never comes back as "only checked"; applied to again it shows, and cancelled again it leaves again.
// Why (A66, seen live 21 Dec 2026): right after "Application cancelled" the same job stood under Needs you again, so the cancel looked failed. Plays the real session handlers (lib/session-handlers.js) and
// session list (lib/terminals.js) with the window's own pages; only the store, the browser and the question are fakes.
import assert from 'node:assert/strict';
import path from 'node:path';
import {beforeEach, test} from 'node:test';
import {markCancelled} from '../../../lib/job-flags.js';
import {registerSessionHandlers, watchSessions} from '../../../lib/session-handlers.js';
import * as terminals from '../../../lib/terminals.js';
import {install} from '../../tiny-dom.js';

install();
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => real(...args).unref(); }   // the pages' own timers must not keep the test alive
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => find(id) || (() => { const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; })();
const jobsView = Object.assign(doc.createElement('div'), {hidden: true}), query = doc.querySelector.bind(doc);
doc.querySelector = selector => (selector === '.view[data-view="jobs"]' ? jobsView : query(selector));

const CHECK = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: ['Notice period'], match: {missing: [{kind: 'answer', label: 'Notice period', asked: 'Notice period'}], unjudged: 0, unnamed: 0}};   // words-ok: our own read's fields
const urlOf = n => `https://jobs.example.test/${n}`, handles = new Map();
let settings = {};
const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }};
registerSessionHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, appLog: () => {}, storage, getWindow: () => null, here: path.resolve(import.meta.dirname, '../../..'), DEMO: false,
  nativeImage: {createFromPath: () => ({})}, dialog: {showMessageBox: async () => ({response: 0})}, background: () => ({cancel: async () => ({closed: true})}), closeTab: async () => true,
  review: {queueClose: () => {}, tabOpen: () => undefined, delivered: async () => false, tabOf: () => '', forget: () => {}, allStates: () => []}, pipeline: {unapply: async () => ({ok: true})}, server: {}, claudeConsent: async () => true});
// The list as lib/pipeline-commands.js serves it: fresh rows, the person's cancels marked.
const listNow = () => markCancelled(storage, {jobs: [1, 2, 3].map(n => ({url: urlOf(n), title: `Role ${n}`, company: 'Birch', status: 'saved', stage: 'Kit ready', fit: 80, check: CHECK}))});
const answers = {sessions: () => terminals.list(), jobs: () => new Promise(() => {}), sessionCancel: id => handles.get('sessionCancel')({}, id), sessionsCancelAll: () => handles.get('sessionsCancelAll')({})};   // jobs: the slow store has not answered yet
globalThis.window.pilot = new Proxy({}, {get: (_, name) => async (...args) => (answers[name] ? answers[name](...args) : null)});
const {cancelSession} = await import('../../../renderer/pages/session-actions.js');
const {refreshSessions, sessionList} = await import('../../../renderer/pages/sessions.js').then(module => ({refreshSessions: module.refreshSessions, sessionList: () => module.sessionList}));
const {readyGroups} = await import('../../../renderer/ready-groups.js'), {shared} = await import('../../../renderer/pages/shared.js');

// Every state the window draws: the jobs that stand in Applying with no application open, after each change the app tells it.
let drawn = [];
const waiting = () => readyGroups(shared.allJobs, sessionList(), url => shared.allJobs.find(job => job.url === url).check).needs.filter(entry => entry.job).map(({job}) => job.url);
const settle = async () => { for (let turn = 0; turn < 30; turn++) await new Promise(setImmediate); };
const heard = watchSessions(() => {}, storage);   // the app's own listener, as main.js wires it
terminals.onChange(async (event, payload) => { heard(event, payload); await refreshSessions(); drawn.push(waiting()); });
const applyTo = async n => { terminals.startForm({id: `s${n}`, url: urlOf(n), company: 'Birch'}); await settle(); };

beforeEach(async () => { settings = {}; terminals._reset(); await refreshSessions(); shared.allJobs = listNow().jobs; });

test('cancelled, applied to again, cancelled again: it leaves each time, before the job list is read again', async () => {
  assert.deepEqual(waiting(), [1, 2, 3].map(urlOf), 'the control: a job only checked does stand there');
  for (const round of ['first', 'again']) {
    await applyTo(1);
    assert.deepEqual(sessionList().map(item => item.id), ['s1'], `${round}: its application shows`);
    drawn = [];
    await cancelSession(terminals.get('s1'));
    await settle();
    assert.deepEqual(sessionList(), [], round);
    assert.ok(drawn.length && drawn.every(urls => !urls.includes(urlOf(1))), `${round}: it never flashes back (${JSON.stringify(drawn)})`);
    shared.allJobs = listNow().jobs;   // the list read again, or the app restarted
    assert.deepEqual(waiting(), [2, 3].map(urlOf), `${round}: and stays out`);
  }
});

test('Cancel all with three applications: none flashes back', async () => {
  for (const n of [1, 2, 3]) await applyTo(n);
  drawn = [];
  assert.deepEqual(await globalThis.window.pilot.sessionsCancelAll(), {ok: true, count: 3});
  await settle();
  assert.ok(drawn.length >= 3 && drawn.every(urls => !urls.length), JSON.stringify(drawn));
  shared.allJobs = listNow().jobs;
  assert.deepEqual(waiting(), []);
});

// Review of #5059: the mark was never cleared, so a job applied to again stayed hidden once that application ended without a cancel.
test('cancelled, applied to again, and that application ends by itself: the job stands where its check puts it; a new check alone never brings it back', async () => {
  await applyTo(1);
  await cancelSession(terminals.get('s1'));
  await settle();
  shared.allJobs = listNow().jobs.map(job => ({...job, check: {...CHECK, at: 'a newer check'}}));
  assert.deepEqual(waiting(), [2, 3].map(urlOf), 'checked again, still cancelled');
  await applyTo(1);
  assert.deepEqual(settings.scheduledApply.cancelled, [], 'the new application ends the mark');
  terminals.remove('s1');
  await settle();
  assert.deepEqual(waiting(), [1, 2, 3].map(urlOf), 'at once');
  shared.allJobs = listNow().jobs;
  assert.deepEqual(waiting(), [1, 2, 3].map(urlOf), 'and after the list is read again');
});

test('an application that only leaves the list was not cancelled: its job stands there again', async () => {
  await applyTo(2);
  terminals.remove('s2');
  await settle();
  assert.ok(waiting().includes(urlOf(2)));
});
