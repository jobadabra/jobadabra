// An answer given in the app while the form waits at a site's check: kept, then written once the check is passed, before the form is judged again.
// Why (A216, seen live 22 Dec 2026 on 0.9.100): "Geneva" typed for Location, Use pressed, and the drawer said "Could not fill it in": a page at a check takes nothing, and nobody kept the answer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundSession} from '../../extension/background-session.mjs';
import {createCheckPassed} from '../../extension/check-passed.js';
import {createExtensionNews} from '../lib/background-news.js';
import {createKeptForms, keptFormsFor} from '../lib/kept-forms.js';
import {createFormKeeper} from '../lib/kept-forms-keeper.js';
import * as review from '../lib/review.js';
import {registerSessionHandlers} from '../lib/session-handlers.js';
import * as terminals from '../lib/terminals.js';

test('journey: Use at a check, the app restarts, the person does the check: the answer goes in once, before the form is judged', async t => {
  const id = 's1', url = 'https://jobs.example.test/held#jobpilotto-fill=s1', label = 'Location', did = [], handlers = new Map();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-answer-at-check-')), storage = {dir, path: name => path.join(dir, name), settings: () => ({})}, oldChrome = globalThis.chrome;
  t.after(() => { fs.rmSync(dir, {recursive: true, force: true}); review._reset(); terminals._reset(); globalThis.chrome = oldChrome; });
  const keeperOf = kept => createFormKeeper({kept, page: async () => null, send: async () => {}});
  let keeper = keeperOf(keptFormsFor(storage));

  // The extension's side: a held tab whose check is not done yet.
  const stored = {}, tab = {id: 7, windowId: 3, url, status: 'complete'};
  let solved = false;
  const chrome = {storage: {local: {get: async key => ({[key]: stored[key]}), set: async value => { Object.assign(stored, structuredClone(value)); }}}, tabs: {query: async () => [], get: async () => tab},
    windows: {create: async () => ({id: 3, tabs: [tab]}), get: async () => ({id: 3}), update: async () => ({})},
    scripting: {executeScript: async ({args: [remember]}) => [{frameId: 0, documentId: 'd1', result: remember ? !solved : solved}]}};
  globalThis.chrome = chrome;
  const owned = createBackgroundSession({chrome, parseMark: address => new URL(address).hash.match(/jobpilotto-fill=([^&]+)/)?.[1] || ''});
  const news = createExtensionNews({store: {afterCheck: async () => ({check: {again: 1, solved: true}})}, checks: {still() {}, passed() {}}, log: () => {}, stopAsked: () => false, cache() {}, latest: new Map(), markManualFor: async () => ({}), now: Date.now,
    keeper: {waitingAnswers: session => keeper.waitingAnswers(session), answersPlaced: (session, placed) => keeper.answersPlaced(session, placed)}});
  const tell = (_, payload) => news.other(payload, {id, url}, 'o1');
  const checks = createCheckPassed({owned: () => owned, tell, go: async () => did.push('page let go'), write: async (session, answers) => { did.push(answers); return answers; }, hold: async () => did.push('held'), done: () => {}, isStopped: () => false,
    jobOf: async () => url, note: () => {}, judge: async () => { did.push('judged'); return true; }, reader: () => ({askKind: async () => null, readAgain: async () => did.push('read')})});
  await owned.start({session: id, url, mode: 'fill'});
  await owned.requireManual(id, 'captcha_runtime');
  await checks.held(id, tab.id, true);

  // The app's side: the drawer's Use on that form.
  review._reset(); terminals._reset();
  terminals.startForm({id, url, company: 'Fictional Studio'});
  registerSessionHandlers({ipcMain: {handle: (name, run) => handlers.set(name, run)}, storage, appLog: () => {}, review, learnUse: {remember: async () => {}, save: async () => {}}});
  const report = () => (review.report([terminals.get(id)], {url, session: id, tab: tab.id, boot: 'held', total: 2, left: 1, pending: [label]}).commands || []).filter(command => command.fill);
  report();
  terminals.record(id).background = {state: 'manual_submit_required', manualOverride: true, reason: 'captcha_runtime', submittedAt: 0};
  assert.deepEqual(await handlers.get('sessionFillField')({}, id, label, 'Geneva'), {ok: true, afterCheck: true});
  assert.equal(await checks.look(id), '');
  assert.deepEqual([report(), did], [[], []], 'nothing reaches the page while the check stands');

  keeper = keeperOf(createKeptForms(path.join(dir, 'kept-forms')));   // the app is closed and opened again
  solved = true;
  assert.equal(await checks.look(id), 'on');
  assert.deepEqual(did, ['page let go', [{label, value: 'Geneva'}], 'judged']);
  assert.deepEqual(keeper.waitingAnswers(id), [], 'written once, then no longer kept');
});
