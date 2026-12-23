// An ended Apply batch (lib/apply-batch-record.js) or a scheduled Apply run (lib/scheduled-report.js) as its run panel says it: the result in one line, each job with its state and why, and the one next step.
// Pure: Recent activity's row, the bottom bar and the panel (pages/activity-apply.js) all read it, so they never disagree. Guard: test/unit/renderer/apply-run-model.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {scheduledLine, scheduledTarget, scheduledWords} from '../i18n/scheduled-words.js';
import {resultView} from './apply-result-model.js';

const w = (key, values) => t(`pagesApplyRuns.${key}`, values);
// What became of a job of a scheduled run: [word, tone]. The groups are the report's own (lib/scheduled-report.js jobsOf).
const GROUPS = {sent: ['sent', 'good'], unsure: ['unsure', 'warn'], ready: ['submit', 'info'], auto: ['auto', 'neutral'], needs: ['needs', 'warn'], unread: ['unread', 'warn']};
const COUNTED = {sent: 'sent', unsure: 'unsure', ready: 'ready', auto: 'auto', needs: 'needs'};
const STEPS = {applying: ['openApplying', 'nextApplying'], ready: ['openReady', 'nextReady'], jobs: ['openJobs', 'nextJobs'], schedules: ['openSchedules', 'nextWaits']};
const stepTo = go => ({go, label: w(STEPS[go][0]), line: w(STEPS[go][1])});
const again = () => ({go: 'again', label: t('pagesApplyBatch.again'), line: w('nextAgain')});

function batchView({batch, stopped}) {
  const {asked = 0, jobs = [], halted = ''} = batch, started = jobs.filter(job => job.status === 'started').length;
  const view = resultView({ok: started > 0, error: halted, outcomes: jobs, waitingForYou: batch.waitingForYou, alreadyApplying: batch.alreadyApplying});
  const title = stopped === 'you' && !started ? t('pagesApplyBatch.stopped') : !started ? w('none') : started < asked ? w('partly', {started, asked}) : w('started', {count: started});
  const why = halted || (stopped === 'you' && !started ? t('pagesApplyBatch.stoppedYou') : view.note && jobs.length ? view.note.text : '');
  return {title, summary: [why, view.leftOut].filter(Boolean).join(' '), started, rows: view.rows.map(({title: name, company, label, tone, reason, url}) => ({title: name, company, label, tone, reason, url})), more: '',
    next: started ? stepTo('applying') : again()};
}
function scheduledView({tally, jobs = []}, locale) {
  const {title, body} = scheduledWords(tally, locale), target = scheduledTarget(tally), named = {};
  for (const {group} of jobs) named[group] = (named[group] || 0) + 1;
  const hidden = jobs.length ? Object.entries(COUNTED).reduce((sum, [group, key]) => sum + Math.max(0, (tally[key] || 0) - (named[group] || 0)), 0) : 0;
  return {title, summary: body, started: tally.sent || 0, more: hidden ? w('more', {count: hidden}) : '', next: stepTo(tally.waits ? 'schedules' : target.view === 'jobs' ? 'jobs' : 'ready'),
    rows: jobs.filter(job => GROUPS[job.group]).map(({group, title: name, company, url}) => ({title: name || company || url, company: name ? company : '', label: w(GROUPS[group][0]), tone: GROUPS[group][1], reason: '', url}))};
}
/** -> {title, summary, started, rows: [{title, company, label, tone, reason, url}], more, next: {go: 'applying' | 'ready' | 'jobs' | 'schedules' | 'again', label, line}}, or null for any other run. */
export function applyRunView(run, locale = 'en') {
  if (!run || run.live || run.waiting) return null;
  return run.batch ? batchView(run) : run.tally ? scheduledView(run, locale) : null;
}
/** The run in one line, for its row and the bar; '' for any other run. */
export const applyRunLine = (run, locale) => (run?.tally ? scheduledLine(run.tally, locale) : applyRunView(run, locale)?.title || '');
