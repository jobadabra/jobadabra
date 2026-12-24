// The Apply batch as one row of Recent activity (owner, 18 Dec 2026, via coordinator 27: the restart pop-up said a preparation was under way, Recent activity had no row for it):
// while it prepares, its card's own words and step with Stop (renderer/batch-card.js batchView); once it ended it is a run (lib/apply-batch-record.js). The list reads runs only, so this row is drawn
// beside them (pages/activity-batch-row.js). Pure. Guard: test/unit/renderer/activity-batch.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {batchView, singleStartView} from './batch-card.js';

const w = (key, values) => t(`pagesApplyBatch.${key}`, values);

/**
 * The row of the batch under way (`batch`, main's 'applyBatch' state): {live, name, what, pill: [label, tone], stop, at}, or null. Once it ended it is a run of its own (lib/apply-batch-record.js).
 * A batch held for the person's check, or cut off by the app's quit, shows its card's words without Stop; one that stopped is a run already.
 */
export function batchRowView(batch, now = Date.now()) {
  const view = batch?.state === 'stopped' ? null : batchView(batch, now);
  return view && {live: view.action === 'stop', name: w('rowName'), what: [view.title, view.note, view.timing].filter(Boolean).join(' · '), pill: [view.pill.label, view.pill.tone], stop: view.action === 'stop', at: 0};
}

/** One pending single-job start in Recent activity, with the same progress as Applying. */
export function singleStartRow(start, now = Date.now()) {
  const view = singleStartView(start, now);
  return {live: true, name: view.title, what: [view.note, view.timing].join(' · '), pill: [view.pill.label, view.pill.tone], stop: false, at: 0};
}

/** An Apply preparation in the bar's words, or null; which story the bar tells is bar-story.js's. */
export function applyBarView(state, now = Date.now()) {
  if (state.applyBatch?.state === 'preparing') return batchView(state.applyBatch, now);
  const start = state.applyStarts?.values().next().value;
  return start ? singleStartView(start, now) : null;
}
