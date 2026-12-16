// renderer/batch-card.js: the Apply batch's card says the real step, "still working" after a quiet minute, why fewer went on, the AI's words when it stopped, and Open for the check.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {batchView, leftOut} from '../../../renderer/batch-card.js';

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
  const you = batchView({state: 'stopped', byYou: true, asked: 6, kept: 6}, NOW);
  assert.equal(you.action, null);
  assert.match(you.note, /Nothing was queued/);
  assert.equal(batchView({state: 'check', kept: 5, asked: 6, left: {failed: 1}}, NOW).action, 'check');
  assert.equal(batchView(null), null);
  assert.equal(leftOut({asked: 3, kept: 3, left: {}}), '');
});
