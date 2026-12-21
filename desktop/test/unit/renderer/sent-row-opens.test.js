// A row of Applying → Sent opens what it stands for, by a press or Enter, and its own button keeps its press (A104).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const {reviewList} = await import('../../../renderer/page-parts.js');
const session = [], submitted = [];   // what the Applying page opened: a session in the drawer, a sent job's Submitted page

test('a row with `open` is focusable and opens on a press, Enter or Space; its button does not open it', () => {
  const opened = [], ran = [];
  const list = reviewList([{key: 'a', title: 'Role', open: item => opened.push(item.key), actions: [{label: 'It wasn’t sent', run: () => ran.push(1)}]}, {key: 'b', title: 'Other'}]);
  const [row, plain] = list.querySelectorAll('li');
  assert.equal(row.tabIndex, 0);
  assert.match(row.className, /is-openable/);
  assert.doesNotMatch(plain.className, /is-openable/);
  row.click();
  for (const key of ['Enter', ' ']) row.dispatch('keydown', {key});
  assert.deepEqual(opened, ['a', 'a', 'a']);
  row.dispatch('click', {target: row.querySelector('button')});   // the fake DOM does not bubble: the press as the row hears it
  row.querySelector('button').click();
  assert.deepEqual([opened.length, ran.length], [3, 1]);
});

test('a Send not confirmed yet opens its session, never the job\'s Submitted page; a confirmed job opens that page', async () => {
  const document = globalThis.document;
  for (const id of ['pl-filling-count', 'pl-needs-count', 'pl-sent-count', 'ap-count', 'ss-grid', 'ss-empty', 'ap-now', 'ap-needs-sections', 'ap-sent', 'ap-stage-empty', 'ss-drawer-close', 'ss-drawer-backdrop', 'ss-drawer-layer', 'ss-empty-applied']) {
    const node = document.createElement('div'); node.id = id; document.body.append(node);
  }
  const {init, paintApplying} = await import('../../../renderer/pages/applying-page.js');
  const {shared} = await import('../../../renderer/pages/shared.js');
  init({open: item => session.push(item.id), sentJob: job => submitted.push(job.url)});
  const moved = {id: 'moved', url: 'https://jobs.example/moved', title: 'Role moved', company: 'Co',
    background: {mode: 'full', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', afterPress: 'moved', submittedAt: Date.parse('2026-12-21T16:58:00Z')}};
  shared.allJobs = [{url: 'https://jobs.example/done', title: 'Role done', company: 'Co', stage: 'Applied', applied_on: new Date().toISOString().slice(0, 10)}];   // clock: relative Sent lists the last 7 days from now
  shared.applyingStage = 'sent';
  paintApplying([moved], {titleOf: item => item.title, companyOf: item => item.company, stageOf: () => 'sent'});
  const rows = [...document.getElementById('ap-sent').querySelectorAll('li')];
  rows.find(row => row.dataset.key === 'moved').click();
  assert.deepEqual([session, submitted], [['moved'], []]);
  rows.find(row => row.dataset.key.endsWith('/done')).click();
  assert.deepEqual([session, submitted], [['moved'], ['https://jobs.example/done']]);
});

// A160 (owner's live test of 0.9.89): with a drawer open, a press on a Sent row closed the drawer and opened nothing. The backdrop covers the list, so the press
// lands on it; the row under the press must be found for a Sent row as for a Needs you row (pages/applying-page.js rowUnder).
test('A160: a press over a Sent row, with the drawer open, finds that row under the backdrop', async () => {
  const {rowUnder} = await import('../../../renderer/pages/applying-page.js');
  const rows = [...globalThis.document.getElementById('ap-sent').querySelectorAll('li')];
  const backdrop = globalThis.document.getElementById('ss-drawer-backdrop');
  for (const row of rows) assert.equal(rowUnder([backdrop, row.querySelector('b') || row, row]), row, row.dataset.key);
  assert.equal(rowUnder([backdrop]), null, 'a press on nothing still only closes');
});

test('A160: the press on the backdrop opens that Sent row: an unconfirmed Send its session, a confirmed job its Submitted page with the drawer closed', () => {
  const document = globalThis.document;
  const rows = [...document.getElementById('ap-sent').querySelectorAll('li')];
  const backdrop = document.getElementById('ss-drawer-backdrop'), layer = document.getElementById('ss-drawer-layer');
  const pressOver = key => { layer.hidden = false; document.elementsFromPoint = () => [backdrop, rows.find(row => row.dataset.key.endsWith(key))]; backdrop.dispatch('click', {clientX: 1, clientY: 1}); };
  session.length = 0; submitted.length = 0;
  pressOver('moved');
  assert.deepEqual([session, submitted], [['moved'], []], 'a Send not confirmed yet opens its session in the drawer');
  pressOver('/done');
  assert.deepEqual([session, submitted, layer.hidden], [['moved'], ['https://jobs.example/done'], true], 'a confirmed job opens its Submitted page and the drawer is closed');
});
