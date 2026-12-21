// Guard: safety — explicit Apply retains its mode, while checked jobs open saved details without starting an application.
// Plays the real press: the window's own start (pages/jobs-apply-row.js), handed to the real handler (lib/apply-handlers.js) and runner (lib/apply.js). Only the queue and the browser are fakes that record.
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {applyOne} from '../../../lib/apply.js';
import {registerApplyHandlers} from '../../../lib/apply-handlers.js';
import * as terminals from '../../../lib/terminals.js';
import {readScreenSource} from '../../static-screen-source.js';
import {install} from '../../tiny-dom.js';

const here = path.resolve(import.meta.dirname, '../../..'), URL_ = 'https://jobs.example.test/checked';
const CONFIRMED = {apply: {mode: 'auto', chosenAt: '2026-12-01T00:00:00Z', autoConfirmedAt: '2026-12-01T00:00:00Z'}};
install();
globalThis.window.addEventListener ??= () => {};
globalThis.window.dispatchEvent ??= () => true;

/** The real handler over a fake queue and a fake browser: what a press queued, and what it opened. */
function app() {
  const handles = new Map(), queued = [], opened = [];
  terminals._reset();
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: () => null, needsNotion: () => null, claudeConsent: async () => true, staleNote: () => '',
    background: {enqueue: async (jobs, mode) => { queued.push(mode); return {ok: true, message: 'queued'}; }, handle: () => ({}), cancelTriage: async () => {}},
    applyRunner: {applyOne: (storage, url, details, options) => applyOne(storage, url, details, {...options, term: terminals, open: to => { opened.push(to); return {ok: true}; }, focus: async () => 'none', run: async () => ({}), release: async () => {}, id: () => 's1'})},
    ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log: () => {}, here, toWindow: () => {}, track: () => {}, prepareKitFor: async () => ({}), startClaude: () => ({}), getRecipeReporter: () => null, cloud: {}, storage: {settings: () => CONFIRMED, path: name => path.join('/nonexistent', name)}});
  return {press: handles.get('applyOne'), queued, opened};
}

async function start(options) {
  const {press, queued, opened} = app();
  globalThis.window.pilot = new Proxy({applyReadiness: async () => ({kit: {ok: true}, check: null}), applyOne: (...args) => press({}, ...args)}, {get: (all, key) => all[key] || (async () => ({ok: true, installed: true}))});
  const {shared} = await import('../../../renderer/pages/shared.js'), {createRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
  shared.state = {settings: CONFIRMED}; shared.allJobs = [];
  await createRowApply({url: URL_, title: 'Engineer', company: 'Acme', kit: true}, {rerender: () => {}}).start(null, options);
  return {queued, opened: opened.length, sessions: terminals.list().map(({kind, background}) => ({kind, background: background || null}))};
}

test('Open the form under a confirmed Full automation: one Chrome form for the person, nothing queued, no item that could ever press Submit', async () => {
  assert.deepEqual(await start({pick: {mode: 'check'}}), {queued: [], opened: 1, sessions: [{kind: 'form', background: null}]});
});

test('control: the same press without that pick does queue a Full automation run', async () => {
  assert.deepEqual(await start({}), {queued: ['auto'], opened: 0, sessions: []});
});

test('Needs you opens saved details and the answers queue without a browser fallback', () => {
  const app = readScreenSource(path.join(here, 'renderer/app.js'), 'utf8');
  const readiness = app.match(/readyTab\(\{sessions:[\s\S]*?\}\}\);/)[0];
  assert.match(readiness, /details: job => .*openJobPanel\(job, 'application'\)/);
  assert.match(readiness, /answer: \(job, missing\) => openReadinessQueue\(job, missing, \{stay: true\}\)/);
  assert.match(readiness, /apply: job => rowApply\(job\)\.start\(null\)/);
  assert.doesNotMatch(readiness, /fallback|form: job =>|mode: 'check'/);
});
