// Which ONE story the bottom bar tells (owner, 23 Dec 2026: "more dynamic, more relevant … now it's constantly saying Last refresh and gmail checked"). Pure: the bar draws it
// (pages/activity-bar.js), in words from the run rows. Order: what just ended, what runs now, what is blocked, the latest news you have not opened, else a quiet summary.
// Guard: test/unit/renderer/bar-story.test.js.
import {runWarned} from './run-status.js';

export const JUST_MS = 8000;             // a result that just came is said this long, even while another task runs
export const NEWS_MS = 2 * 3600_000;     // unopened news stays this long, then it is history
const endOf = run => Date.parse(run.endedAt || run.startedAt) || 0;

/** Is a finished run worth the bar? A check that found nothing never is, nor a run you stopped yourself; one that failed, did not run (the trial is over) or left something over always is. */
export function isNews(run) {
  if (!run || run.live || run.waiting || run.stopped === 'you') return false;
  if (run.ok === false || run.skipped || runWarned(run)) return true;
  if (!run.kind || run.kind === 'search') return run.new > 0;
  if (run.kind === 'mail') return !!run.updates?.length;
  return true;
}

/**
 * -> {kind: 'ended' | 'running' | 'applying' | 'blocked' | 'news' | 'quiet' | 'first', run?, block?, more: how many other stories wait behind it}.
 * running: the runs under way; applying: an Apply batch being prepared (activity-batch.js applyBarView) or null; runs: the finished ones; blocked: what stops tasks now, the worst first;
 * opened: the ids of runs already opened; showing: the id the open panel shows (the bar leaves it out); now: the clock in ms.
 */
export function barStory({running = [], applying = null, runs = [], blocked = [], opened = new Set(), showing = null, now}) {
  const left = run => run.id == null || run.id !== showing;
  const live = running.filter(left).sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0));   // the last started first
  const news = runs.filter(run => left(run) && isNews(run) && !opened.has(run.id) && now - endOf(run) < NEWS_MS).sort((a, b) => endOf(b) - endOf(a));
  const just = news.filter(run => now - endOf(run) < JUST_MS);
  const stories = [
    ...just.map(run => ({kind: 'ended', run})),
    ...live.map(run => ({kind: 'running', run})),
    ...(applying ? [{kind: 'applying'}] : []),
    ...blocked.map(block => ({kind: 'blocked', block})),
    ...news.filter(run => !just.includes(run)).map(run => ({kind: 'news', run})),
  ];
  if (stories.length) return {...stories[0], more: stories.length - 1};
  return {kind: runs.length || running.length ? 'quiet' : 'first', more: 0};
}
