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

// QA report 18 Dec 2026, item 11 (P1): a job without a kit said "Apply automatically" while its tooltip said "you review and submit" (the label followed the mode,
// the tip was one fixed text). Both come from the job's own mode now, with or without a kit: the label and the tip name the same final actor.
test('label and tip follow the same mode, in all 3 modes, with and without a kit', async () => {
  const {rowMain} = await import('../../../renderer/apply-settings-model.js');
  const submits = {check: /you review and submit/i, fill: /you review it .*and submit/i, auto: /fills and submits/i};
  for (const mode of ['check', 'fill', 'auto']) for (const kit of [true, false]) {
    const {label, tip, kind} = rowMain(saved(mode), {status: 'new', kit: kit ? {} : null});
    assert.equal(kind, 'apply');
    assert.equal(label, rowApply(saved(mode)).label, `${mode}, kit ${kit}`);
    assert.match(tip, submits[mode], `${mode}, kit ${kit}: the tip says who submits`);
  }
});

// Item 14: a dismissed job kept its enabled Apply as the main action. Its main action is Save (the ⋯ menu's way back); Apply comes back once it is saved.
test('a dismissed job offers Save, never Apply, as its main action', async () => {
  const {rowMain} = await import('../../../renderer/apply-settings-model.js');
  for (const kit of [{}, null]) {
    const main = rowMain(saved('auto'), {status: 'dismissed', kit});
    assert.equal(main.kind, 'save');
    assert.equal(main.label, 'Save');
  }
});

// Coordinator 27, 18 Dec 2026 (the same class as item 11): while a kit is drafted the tip said "then the form opens in Chrome" in every mode. It names the mode's own next step.
test('while preparing, the tip names the same mode as the label', async () => {
  const {rowMain} = await import('../../../renderer/apply-settings-model.js');
  const next = {check: /opens in Chrome/i, fill: /hidden browser.*you review/i, auto: /hidden browser.*submits/i};
  for (const mode of ['check', 'fill', 'auto']) {
    const {tip} = rowMain(saved(mode), {status: 'new', kit: null}, {preparing: true});
    assert.match(tip, /^Preparing your application/);
    assert.match(tip, next[mode], mode);
  }
});

test('dismissed rows keep Save in the menu when a handoff or session takes the main button', async () => {
  const {savePlacement} = await import('../../../renderer/apply-settings-model.js');
  const job = {status: 'dismissed', url: 'https://example.test/job'};
  assert.equal(savePlacement(job, null), 'main');
  assert.equal(savePlacement({...job, ready: true}, null), 'menu');
  assert.equal(savePlacement(job, {ready: true}), 'menu');
  assert.equal(savePlacement({...job, stage: 'Applying'}, null), 'menu');
  assert.equal(savePlacement({...job, status: 'saved'}, null), null);
});
