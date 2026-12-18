// A job marked not eligible, with Full automation saved (owner's screenshot, 18 Dec 2026): its yellow "Apply automatically" filled the form and never sent it, since Full
// automation stops at Submit for such a job (lib/background-apply-store.js kitAllows). The row says what will happen instead: Apply in the background, started in that mode
// (owner, 18 Dec 2026: "Apply in the background (Recommended)"). renderer/apply-settings-model.js rowMode.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../../i18n/screens-pages.js';
import {rowApply, rowMode} from '../../../renderer/apply-settings-model.js';

const saved = (mode, extra = {}) => ({apply: {mode, chosenAt: '2026-12-18T08:00:00Z', ...(mode === 'auto' ? {autoConfirmedAt: '2026-12-18T08:00:00Z'} : {}), ...extra}});

test('a not-eligible job with Full automation saved reads and starts as Apply in the background', () => {
  const job = {ineligible: 'Needs a work permit for Switzerland'};
  assert.equal(rowMode(saved('auto'), job), 'fill');
  assert.equal(rowApply(saved('auto'), job).label, 'Apply in background');
});

test('every other job keeps the saved mode\'s words', () => {
  assert.equal(rowMode(saved('auto'), {ineligible: ''}), 'auto');
  assert.equal(rowApply(saved('auto'), {}).label, 'Apply automatically');
  assert.equal(rowMode(saved('auto', {allowIneligible: true}), {ineligible: 'Needs a work permit for Switzerland'}), 'auto', 'the person allowed not-eligible jobs: Full automation may send them');
  assert.equal(rowMode(saved('check'), {ineligible: 'Needs a work permit for Switzerland'}), 'check', 'Chrome: the person submits anyway');
  assert.equal(rowApply(saved('fill')).label, 'Apply in background', 'no job: the saved mode');
});
