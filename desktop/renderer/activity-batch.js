// The Apply batch as one row of Recent activity (owner, 18 Dec 2026, via coordinator 27: the restart pop-up said a preparation was under way, Recent activity had no row for it):
// while it prepares, its card's own words and step with Stop (renderer/batch-card.js batchView); once it ended, how it ended, for a day. The list reads runs only, so this row is drawn
// beside them (pages/activity-batch-row.js). Pure. Guard: test/unit/renderer/activity-batch.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {batchView, singleStartView} from './batch-card.js';
import {resultView} from './apply-result-model.js';

const w = (key, values) => t(`pagesApplyBatch.${key}`, values);
const DAY_MS = 24 * 3600_000;   // an ended batch's row stays this long, then it is history

/**
 * How a batch ended, from the app's answer to Apply (`result`) for `asked` jobs at `at`: {asked, started, leftOut, at}. A batch opened in Chrome tabs answers its `jobs` (one tab each)
 * and no outcomes when nothing was drafted (lib/apply.js openBatchInChrome; Claude review on #4870): its tabs are what started.
 */
export function doneOf(result, asked, at = Date.now()) {
  const outcomes = result?.outcomes || [], tabs = result?.ok && Array.isArray(result.jobs) && !outcomes.length ? result.jobs.length : 0;
  const started = tabs || outcomes.filter(item => item.status === 'started').length;
  return {asked: Number(asked) || started, started, leftOut: resultView(result).leftOut || '', at};
}

/**
 * The row: the batch under way (`batch`, main's 'applyBatch' state) wins over the last one that ended (`done`, doneOf). -> {live, name, what, pill: [label, tone], stop, at} or null.
 * A batch held for the person's check shows its card's words without Stop.
 */
export function batchRowView(batch, done, now = Date.now()) {
  const view = batchView(batch, now);
  if (view) return {live: view.action === 'stop', name: w('rowName'), what: [view.title, view.note, view.timing].filter(Boolean).join(' · '), pill: [view.pill.label, view.pill.tone], stop: view.action === 'stop', at: 0};
  if (!done || now - done.at > DAY_MS) return null;
  const head = done.started === done.asked ? w('done', {count: done.started}) : w('partly', {started: done.started, asked: done.asked});
  return {live: false, name: w('rowName'), what: [head, done.leftOut].filter(Boolean).join(' · '), pill: [w('finishedPill'), done.started ? 'good' : 'warn'], stop: false, at: done.at};
}

/** One pending single-job start in Recent activity, with the same progress as Applying. */
export function singleStartRow(start, now = Date.now()) {
  const view = singleStartView(start, now);
  return {live: true, name: view.title, what: [view.note, view.timing].join(' · '), pill: [view.pill.label, view.pill.tone], stop: false, at: 0};
}

/** The bar represents Apply preparation only when it is free of a running task. */
export function applyBarView(state, running, now = Date.now()) {
  if (running) return null;
  if (state.applyBatch?.state === 'preparing') return batchView(state.applyBatch, now);
  const start = state.applyStarts?.values().next().value;
  return start ? singleStartView(start, now) : null;
}
