// Dismissing a checked job from its row, and its Undo (owner, 21 Dec 2026: "doesn't show any loading/progress state"; "Yes, add Undo (Recommended)"): with a store that takes seconds the row is busy from the press,
// a refusal frees it and says why, and Undo only puts the job's stage back: it starts no application.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the window's clocks never hold the test open
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => {
  const old = find(id);
  if (old) return old;
  const node = Object.assign(doc.createElement('div'), {id});
  doc.body.append(node);
  return node;
};
doc.querySelector = (real => selector => real(selector) || {hidden: true})(doc.querySelector.bind(doc));
const calls = [];
let answer;
let undoOnly;
let skipAnswer = {ok: false, error: 'the dismissal was refused'};
const application = {id: 'a', kind: 'form', url: 'https://jobs.example.test/2', title: 'Engineer', company: 'Contoso', status: 'input', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'stopped'}};   // words-ok: our own state ids
globalThis.window.pilot = new Proxy({
  setStatus: (url, status) => { calls.push(['setStatus', url, status]); return new Promise(resolve => { answer = resolve; }); },
  sessionCancel: async () => ({ok: false, error: 'the cancel was refused'}), sessionSkip: async () => skipAnswer,
  sessions: async () => { calls.push(['sessions']); return [{...application, cancelling: false}]; },
  undoDismiss: async url => { calls.push(['undoDismiss', url]); return undoOnly && url !== undoOnly ? {ok: false, error: 'This link was not dismissed'} : {ok: true, stage: 'Kit ready', status: 'saved'}; },
}, {get: (all, key) => all[key] || (async (...args) => { calls.push([key, ...args]); return null; })});
const {cancelSession, dismissJob, isDismissing, skipSession} = await import('../../../renderer/pages/session-actions.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const job = {url: 'https://jobs.example.test/1', title: 'Engineer', company: 'Northwind', stage: 'Kit ready', status: 'saved'};
shared.allJobs = [job];
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const told = () => doc.getElementById('toasts').textContent;

test('a slow store: busy from the press, a second press does nothing, a refusal frees the row and says why', async () => {
  const press = dismissJob(job);
  assert.equal(isDismissing(job), true);
  await dismissJob(job);
  assert.equal(calls.filter(([name]) => name === 'setStatus').length, 1);
  answer({ok: false, error: 'the store is busy'});
  await press;
  assert.equal(isDismissing(job), false);
  assert.match(told(), /the store is busy/);
});

test('Undo puts the stage back and starts nothing', async () => {
  const press = dismissJob(job);
  answer({ok: true, stage: 'Dismissed'});
  await press;
  assert.match(told(), /Job dismissed/);
  calls.length = 0;
  [...doc.getElementById('toasts').querySelectorAll('button')].find(button => /Undo/.test(button.textContent)).click();
  await settle();
  assert.deepEqual(calls.filter(([name]) => name === 'undoDismiss'), [['undoDismiss', job.url]]);
  assert.deepEqual(calls.filter(([name]) => /apply|fill|start|reopen|submit/i.test(name)), [], 'nothing starts');
});

// Coordinator 27, 21 Dec 2026: "If the cancel fails, the row must become pressable again and say why". Main frees the row (test/unit/main/session-cancel-all.test.js); the window reads the list again and says the reason.
for (const [name, press, reason] of [['Cancel application', cancelSession, /the cancel was refused/], ['Dismiss job', skipSession, /the dismissal was refused/]]) test(`${name} refused: the reason is said and the list is read again, so the row can be pressed`, async () => {
  const {rowOf} = await import('../../../renderer/pages/needs-list.js'), sessions = await import('../../../renderer/pages/sessions.js');
  calls.length = 0;
  await press({...application, cancelling: true});
  assert.match(told(), reason);
  assert.equal(calls.filter(([call]) => call === 'sessions').length, 1);
  const item = sessions.sessionList.find(one => one.id === 'a');
  const row = rowOf({key: 'a', step: ['FillAgain', {stopped: true}], title: 'Engineer', company: 'Contoso', press() {}, menu: () => [], ending: !!item.cancelling}, () => {});
  assert.ok([...row.querySelectorAll('button')].every(button => !button.disabled), 'both its button and its ⋯');
});

test('session Undo restores only its dismissed URL when the job has multiple copies', async () => {
  const merged = {...job, url: application.url, copies: [application.url, job.url]};
  shared.allJobs = [merged];
  skipAnswer = {ok: true, closed: true};
  undoOnly = application.url;
  await skipSession(application);
  assert.equal(merged.stage, 'Dismissed');
  calls.length = 0;
  [...doc.getElementById('toasts').querySelectorAll('button')].filter(button => /Undo/.test(button.textContent)).at(-1).click();
  await settle();
  assert.deepEqual(calls.filter(([name]) => name === 'undoDismiss'), [['undoDismiss', application.url]]);
  assert.equal(merged.stage, 'Kit ready');
  assert.match(told(), /back/i);
});

test('checked-job Undo restores every copy dismissed by that row', async () => {
  undoOnly = null;
  const merged = {...job, copies: [job.url, application.url]};
  shared.allJobs = [merged];
  calls.length = 0;
  const press = dismissJob(merged);
  answer({ok: true, stage: 'Dismissed'});
  await settle();
  answer({ok: true, stage: 'Dismissed'});
  await press;
  assert.deepEqual(calls.filter(([name]) => name === 'setStatus').map(([, url]) => url), merged.copies);
  calls.length = 0;
  [...doc.getElementById('toasts').querySelectorAll('button')].filter(button => /Undo/.test(button.textContent)).at(-1).click();
  await settle();
  assert.deepEqual(calls.filter(([name]) => name === 'undoDismiss').map(([, url]) => url), merged.copies);
  assert.equal(merged.stage, 'Kit ready');
});
