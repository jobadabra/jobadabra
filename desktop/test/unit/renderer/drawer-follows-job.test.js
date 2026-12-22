// The open drawer follows its JOB when the session id changes, and never shows another application (seen live on 0.9.84, 21 Dec 2026: Continue jumped to another job).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
Object.defineProperty(Object.getPrototypeOf(globalThis.document.createElement('div')), 'childNodes', {configurable: true, get() { return this.children; }});
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => real(...args).unref(); }   // the pages' own timers must not keep the test alive
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => find(id) || (() => { const node = doc.createElement('div'); node.id = id; node.append(doc.createElement('span')); doc.body.append(node); return node; })();
Object.getPrototypeOf(doc.createElement('div')).querySelector ||= () => doc.createElement('span');
const item = (id, job) => ({id, kind: 'form', url: `https://jobs.example.test/${job}`, title: job, company: 'Northwind', status: 'done', note: '', startedAt: '2026-12-21T09:00:00Z', background: {mode: 'fill', state: 'needs_user_handoff'}});
let list = [];
globalThis.window.pilot = new Proxy({}, {get: (_, name) => async () => (name === 'sessions' ? list : null)});
const {refreshSessions} = await import('../../../renderer/pages/sessions.js');
const {renderSessionPage} = await import('../../../renderer/pages/session-log.js');
await import('../../quiet-menu.js');
const {shared} = await import('../../../renderer/pages/shared.js');
const layer = doc.getElementById('ss-drawer-layer');

test('A93: a new session id for the same job keeps the drawer on it; a job that is gone closes it', async () => {
  list = [item('other', 'other'), item('old', 'mine')];
  await refreshSessions();
  shared.openSessionId = 'old';
  layer.hidden = false;
  renderSessionPage();
  list = [item('other', 'other'), item('new', 'mine')];
  await refreshSessions();
  renderSessionPage();
  assert.deepEqual([shared.openSessionId, layer.hidden], ['new', false]);
  list = [item('other', 'other')];
  await refreshSessions();
  renderSessionPage();
  assert.equal(layer.hidden, true, 'never another job in the open drawer');
});

test('a session asked for before it is listed keeps the request: the job fallback does not take it back', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-12-21T12:00:00Z')});
  list = [item('a', 'first')];
  await refreshSessions();
  shared.openSessionId = 'a';
  layer.hidden = false;
  renderSessionPage();
  Object.assign(shared, {openSessionId: 'b', openWanted: {id: 'b', at: Date.parse('2026-12-21T12:00:00Z')}});
  renderSessionPage();
  assert.equal(shared.openSessionId, 'b');
});

// A106 (21 Dec 2026, seen live): after a confirmed Send the drawer showed another application. It stays on the sent one and says Sent, whoever confirmed it.
for (const [who, last, stage, text] of [['the site', {state: 'receipt_confirmed'}, '', /The site received it|Sent/], ['the person', {state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, 'Applied', /Sent/]]) {
  test(`an application recorded as sent by ${who} keeps the open drawer, on Sent, when it leaves the list`, async () => {
    list = [item('other', 'other'), {...item('mine', 'mine'), background: {...last, mode: 'fill', submittedAt: 1}}];
    await refreshSessions();
    shared.openSessionId = 'mine';
    layer.hidden = false;
    renderSessionPage();
    shared.allJobs = stage ? [{url: list[1].url, stage}] : [];
    list = [list[0]];
    await refreshSessions();
    renderSessionPage();
    renderSessionPage();
    assert.deepEqual([shared.openSessionId, layer.hidden], ['mine', false]);
    assert.match(doc.getElementById('ss-question').textContent, text);
    assert.equal(doc.getElementById('ss-actions').querySelectorAll('button').length, 0, 'nothing left to press');
    if (who === 'the person') assert.doesNotMatch(doc.getElementById('ss-question').textContent, /The site received it/);
    shared.allJobs = [];
  });
}

test('the person\'s own "sent" keeps the drawer even before the Jobs list says Applied', async () => {
  list = [item('other', 'other'), {...item('mine', 'mine'), live: true, background: {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', mode: 'fill', submittedAt: 1}}];
  await refreshSessions();
  shared.openSessionId = 'mine';
  layer.hidden = false;
  shared.allJobs = [];
  renderSessionPage();
  shared.saidSent = new Set(['mine']);
  list = [list[0]];
  await refreshSessions();
  renderSessionPage();
  assert.deepEqual([shared.openSessionId, layer.hidden], ['mine', false]);
  shared.saidSent.clear();
});

// A126 (owner, 22 Dec 2026: "If we opened a session in the drawer, we should follow that session", "Focus the new tab"; again on 0.9.88: while the drawer is open, every move of its job changes the tab).
const BACKGROUNDS = {
  filling: {mode: 'fill', state: 'filling', readyAt: 0},
  needs: {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: Date.now() - 60000},
  ready: {mode: 'fill', state: 'ready_for_review', readyToSendAt: Date.now() - 1000},
  sent: {mode: 'fill', state: 'receipt_confirmed', submittedAt: Date.now() - 1000},
};
let sink = [];
doc.addEventListener('session-opened', event => sink.push(event.detail.stage));
const MOVES = [['filling', 'needs'], ['needs', 'ready'], ['ready', 'sent'], ['sent', 'filling'], ['filling', 'ready'], ['needs', 'filling']];
for (const [from, to] of MOVES) {
  test(`the list follows the open session from ${from} to ${to}, once, with the drawer open`, async () => {
    const stages = sink = [];
    const at = stage => [{...item('s1', 'follow'), status: 'done', background: BACKGROUNDS[stage]}];
    layer.hidden = true;
    renderSessionPage();   // a closed drawer forgets the stage it saw
    list = at(from);
    await refreshSessions();
    shared.openSessionId = 's1';
    layer.hidden = false;
    renderSessionPage();
    renderSessionPage();
    assert.deepEqual(stages, [], 'a redraw in the same stage changes no tab');
    list = at(to);
    await refreshSessions();
    renderSessionPage();
    renderSessionPage();
    assert.deepEqual([stages, layer.hidden], [[to], false], 'one switch to the new stage, the drawer stays open');
    await new Promise(resolve => setImmediate(resolve));   // the scroll into view runs on the next frame
  });
}

test('a session opened again after another one does not switch the tab a second time', async () => {
  const stages = sink = [];
  const at = (id, stage) => ({...item(id, id), status: 'done', background: BACKGROUNDS[stage]});
  layer.hidden = true;
  renderSessionPage();
  list = [at('a', 'filling'), at('b', 'filling')];
  await refreshSessions();
  layer.hidden = false;
  shared.openSessionId = 'a';
  renderSessionPage();
  shared.openSessionId = 'b';
  renderSessionPage();
  list = [at('a', 'needs'), at('b', 'filling')];
  await refreshSessions();
  shared.openSessionId = 'a';
  renderSessionPage();
  assert.deepEqual(stages, [], 'its first look after the switch asks for nothing');
  await new Promise(resolve => setImmediate(resolve));
});
