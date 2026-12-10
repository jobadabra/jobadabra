// The Find jobs row as the person sees it (owner, 9 Dec 2026: "add this compact version, that can be expanded in what we have as a current"): drawn into a tiny DOM,
// the row's buttons and the full card's collapse and × are pressed and their handlers run. Renderer: renderer/pages/find-row.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install({realNodeLists: true});
const {drawRow, rowTools} = await import('../../../renderer/pages/find-row.js');
const {findCard} = await import('../../../renderer/find-card-model.js');
const {findRow} = await import('../../../renderer/find-row-model.js');

const LOG = ['Job boards first: reading the 4 that gave you jobs in this field before, beside the employer sites: Jobup, Indeed CH, Monster, Xing',
  'Added 6 new job(s): Zurich 6', '⏳ Reading employer job sites: 27 of 80'];
const pressed = [];
const on = Object.fromEntries(['stop', 'details', 'show', 'retry', 'dismiss', 'expand', 'collapse'].map(name => [name, () => pressed.push(name)]));
const find = (root, cls) => { const all = [root, ...root.querySelectorAll('*')]; return all.find(node => String(node.className || '').split(' ').includes(cls)) || null; };

test('a running search is one line with Live updates, Stop and expand; the log opens under it and the line stays one line', () => {
  const card = globalThis.document.createElement('section');
  drawRow(card, findRow(findCard({running: {kind: 'search', log: LOG}}), {log: LOG}), on, {stoppable: true});
  assert.ok(find(card, 'find-row-line'));
  assert.ok(find(card, 'find-row-stop') && find(card, 'find-row-expand'));
  assert.equal(find(card, 'find-row-dismiss'), null, 'no × while it runs');
  const log = find(card, 'find-row-log'), toggle = find(card, 'find-live-toggle');
  assert.equal(log.hidden, true, 'closed by default');
  toggle.onclick();
  assert.equal(log.hidden, false, 'Live updates opens the log under the row');
  toggle.onclick();
  pressed.length = 0;
  find(card, 'find-row-expand').onclick();
  assert.deepEqual(pressed, ['expand']);
});

test('a finished search has × and expand; the full card gets collapse and × (a running one only collapse)', () => {
  const run = {ok: true, new: 14, startedAt: '2026-12-09T10:00:00Z', endedAt: '2026-12-09T10:04:00Z', log: LOG};
  const row = findRow(findCard({last: run, finishedHere: true, listed: 20}), {run, strong: 3});
  const card = globalThis.document.createElement('section');
  drawRow(card, row, on);
  pressed.length = 0;
  find(card, 'find-row-show').onclick(); find(card, 'find-row-dismiss').onclick(); find(card, 'find-row-expand').onclick();
  assert.deepEqual(pressed, ['show', 'dismiss', 'expand']);
  const tools = rowTools(row, on);
  pressed.length = 0;
  find(tools, 'find-row-collapse').onclick(); find(tools, 'find-row-dismiss').onclick();
  assert.deepEqual(pressed, ['collapse', 'dismiss']);
  const running = rowTools(findRow(findCard({running: {kind: 'search', log: LOG}}), {log: LOG}), on);
  assert.ok(find(running, 'find-row-collapse'));
  assert.equal(find(running, 'find-row-dismiss'), null);
});
