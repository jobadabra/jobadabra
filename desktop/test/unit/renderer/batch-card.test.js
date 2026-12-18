// renderer/batch-card.js: the Apply batch's card says the real step, "still working" after a quiet minute, why fewer went on, the AI's words when it stopped, and Open for the check.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {batchView, begunToast, justBegun, leftOut} from '../../../renderer/batch-card.js';

const NOW = 10_000_000;
test('the real step, a bar from the count, and "still working" once a step is quiet for a minute', () => {
  const busy = {state: 'preparing', asked: 10, kept: 6, count: 6, left: {closed: 4}, step: 'tailor', at: 2, total: 6, job: 'SRE · Glacier Labs'};
  assert.equal(batchView({...busy, since: NOW - 20_000}, NOW).note, 'Tailoring CV 2 of 6: SRE · Glacier Labs');
  const slow = batchView({...busy, since: NOW - 125_000}, NOW);
  assert.equal(slow.note, 'Tailoring CV 2 of 6: SRE · Glacier Labs · still working · 2 min');
  assert.equal(slow.share, 1 / 6);
  assert.equal(slow.more, '6 of 10: 4 no longer open');
  assert.equal(slow.action, 'stop');
  assert.equal(batchView({...busy, step: 'list', since: NOW}, NOW).share, null, 'no count yet: no bar');
});

test('stopped by the AI: its own words and AI settings; stopped by the person: said, no button; the check: Open', () => {
  const ai = batchView({state: 'stopped', asked: 6, kept: 6, error: 'Gemini: your Google API key has no credit'}, NOW);
  assert.deepEqual([ai.pill.label, ai.note, ai.action], ['Stopped by the AI', 'Gemini: your Google API key has no credit', 'ai']);
  assert.equal(batchView({state: 'stopped', asked: 10, kept: 3, left: {failed: 7}, error: 'Gemini: key has no credit'}, NOW).more, '7 not prepared: the AI had no credit');
  const you = batchView({state: 'stopped', byYou: true, asked: 6, kept: 6}, NOW);
  assert.equal(you.action, null);
  assert.match(you.note, /Nothing was queued/);
  assert.equal(batchView({state: 'check', kept: 5, asked: 6, left: {failed: 1}}, NOW).action, 'check');
  assert.equal(batchView(null), null);
  assert.equal(leftOut({asked: 3, kept: 3, left: {}}), '');
});

// Review of #4805: the "in the background" toast came before the app had taken the batch, and "one batch at a time" was said as an error in other words.
test('"Preparing … in the background" is said once, when the app has begun the batch, never for a window that opens mid-batch', () => {
  const first = {state: 'preparing', step: 'list', at: 0, asked: 10, since: 5};
  assert.equal(justBegun(null, first), true);
  assert.equal(justBegun(first, {...first}), false, 'the same batch again: said once');
  assert.equal(justBegun(first, {...first, step: 'kit', at: 1}), false);
  assert.equal(justBegun({state: 'stopped'}, {...first, since: 9}), true, 'a new batch after a stopped one');
  assert.equal(begunToast(first).title, 'Preparing 10 applications in the background');
  assert.equal(begunToast({...first, mode: 'auto'}).title, 'Preparing 10 applications in the background · Full automation', 'the toast names the batch\'s mode');
  const dock = fs.readFileSync(new URL('../../../renderer/pages/batch-dock.js', import.meta.url), 'utf8');
  assert.match(dock, /applyBatchState\?\.\(\)\)\.then\(state => \{ if \(state\) setBatch\(state, \{announce: false\}\)/, 'a window opening mid-batch does not announce it');
});

test('the dialog says its own words for "one batch at a time", plainly, and no toast before the app answers', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pages/jobs-apply.js', import.meta.url), 'utf8');
  assert.match(source, /message\('apply-message', t\('pagesApplyBatch\.alreadyPreparing', \{count: shared\.applyBatch\.asked\}\), ''\)/);
  assert.doesNotMatch(source, /toastMessage\(\{title: t\('pagesApplyBatch\.started'/, 'the start toast is batch-dock.js\'s, once the app has begun');
});

// The owner's 10-job batch of 17 Dec 2026: held for the form check at 03:54, the folded dock still said "1 preparing" for 20 minutes while it waited for him.
test('the folded dock says preparing only while the batch prepares; a batch held for the check says it waits for you', () => {
  assert.equal(batchView({state: 'preparing', asked: 10, step: 'list', since: 0}, 0).dock, '1 preparing');
  const held = batchView({state: 'check', asked: 10, kept: 10, count: 10, left: {}});
  assert.equal(held.dock, 'Ready for your check (10)');
  assert.notEqual(batchView({state: 'stopped', asked: 10, error: 'AiLimit: no credit'}).dock, '1 preparing');
  assert.notEqual(batchView({state: 'ended', asked: 10}).dock, '1 preparing');
  const sessions = fs.readFileSync(new URL('../../../renderer/pages/sessions.js', import.meta.url), 'utf8');
  assert.match(sessions, /pill\(batch\.dock, batch\.pill\.tone\)/, 'the dock header draws the card\'s own words');
});

// QA report 18 Dec 2026 (0.9.65, #04): three prepared jobs became "Ready for your check (0)". The app ends the batch (its state cleared) before the check reaches the card, so the card
// spread an empty state and had no count. The held state takes its count from the check's own jobs, whatever order the two events come in.
test('the owner\'s QA #04: a batch held for the check counts the check\'s jobs, also when the batch state was cleared first', async () => {
  const {heldForCheck} = await import('../../../renderer/batch-card.js');
  const check = {check: {jobs: [{url: 'a'}, {url: 'b'}, {url: 'c'}]}};
  assert.equal(batchView(heldForCheck(null, check)).title, 'Ready for your check (3)', 'the state was cleared first');
  assert.equal(batchView(heldForCheck({state: 'preparing', asked: 3, kept: 3, count: 3}, check)).title, 'Ready for your check (3)', 'positive control: the state was still there');
  assert.equal(heldForCheck({state: 'preparing', asked: 5, kept: 5}, {check: {jobs: [{url: 'a'}]}}).kept, 1, 'the check\'s own count, not the batch\'s');
});

test('batch elapsed time keeps growing while the current step clock resets for the next job', () => {
  const began = Date.parse('2026-12-18T10:00:00Z');
  const first = {state: 'preparing', step: 'kit', at: 1, total: 3, job: 'Glacier Labs', began, since: began + 5_000};
  const second = {...first, at: 2, job: 'Fictional Air', since: began + 82_000};
  assert.match(batchView(first, began + 81_000).timing, /Batch 1 min 21 s.*Step 1 min 16 s/);
  const view = batchView(second, began + 89_000);
  assert.match(view.timing, /Batch 1 min 29 s.*Step 7 s/);
  assert.match(view.note, /2 of 3.*Fictional Air/);
  assert.equal(view.share, 1 / 3);
});
