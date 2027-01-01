// The bottom bar's one story in words (owner, 23 Dec 2026): title, muted line, tile, progress, its one button and what runs next. Pure: bar-story.js picks the story,
// pages/activity-render.js hands over the run's own words (the same as its row in Run history), activity-bar.js draws the result. Guard: test/unit/renderer/bar-view.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {stepCount} from './run-status.js';

const w = (key, values) => t(`pagesBar.${key}`, values);
const line = (...parts) => parts.filter(Boolean).join(' · ');
const RUNNING = {search: 'finding', mail: 'checkingMail'};
const BLOCKED = {offline: {icon: 'globe', tone: 'warn', title: 'offline', detail: 'offlineNote'}, gmail: {icon: 'mail', tone: 'warn', title: 'gmailOff', detail: 'gmailOffNote', act: ['connect', 'connect']},
  ai: {icon: 'alert', tone: 'bad', detail: 'aiNote', act: ['ai', 'chooseAi']}};

// The one button of a finished run's story: its new jobs, its emails, or another try. Any other run opens by a press on the story itself.
function actionOf({run, kind, rerun}) {
  if (run.ok === false) return rerun ? {do: 'rerun', label: w('runAgain'), kind} : null;
  if (kind === 'mail' && run.updates?.length) return {do: 'open', label: w('read')};
  return kind === 'search' && run.new > 0 ? {do: 'jobs', label: w('seeJobs')} : null;
}
const NO_WORDS = new Set(['', 'Starting', 'Running']);   // a task's or a history row's own placeholder, not a step it reported
const SAYS_STARTING_MS = 60_000;
// Why (owner, 1 Jan 2027: "Finding jobs · Starting… · 15 min 52 s" for a run this computer was not doing): a run read from run history carries where it ran (lib/run-rows.js);
// this computer's own task has none. "Starting…" is true only for a minute.
const AWAY = {mac: 'findingElsewhere', elsewhere: 'findingElsewhere', cloud: 'findingOnServer'};   // GitHub keeps its own words
function stepSaid(run, step, now) {
  if (!NO_WORDS.has(step)) return step;
  if (AWAY[run.where]) return '';
  return now - Date.parse(run.startedAt) >= SAYS_STARTING_MS ? w('noStep') : t('pagesCommon.starting');   // no readable start: just started
}
function runningView({run, kind, name, step, took, queued}, now) {
  const count = stepCount(run.step), said = count && !/\d/.test(step) ? w('count', count) : '';   // the phrase may hold the numbers already
  const title = kind === 'search' && AWAY[run.where] ? w(AWAY[run.where]) : RUNNING[kind] ? w(RUNNING[kind]) : name;
  return {icon: 'spin', tone: 'info', title, detail: line(run.note, stepSaid(run, step, now), said, count ? '' : took, queued ? w('queued', {count: queued}) : ''), percent: count?.percent ?? null};
}

/**
 * story: barStory's answer. row: the story's run in words ({run, kind, name, what, icon, tone, time, step, took, queued, rerun, why: what a failed run means for you}); apply: an Apply preparation's own words (batch-card.js);
 * day: today so far ({parts: ["22 new jobs", …], checked: "40 min ago", newSince}); stop: the AI stop's title; next: {name, when} or null.
 * -> {key, icon, tone, title, detail, percent, more, action: {do, label, kind?} | null, next}. `key` changes only when the story does: a count that moves never fades the line.
 */
export function barView(story, {row = null, apply = null, day = null, stop = '', next = null, now = Date.now()} = {}) {
  const base = {key: `${story.kind}:${story.run?.id ?? story.block ?? ''}`, percent: null, action: null, more: story.more ? w('more', {count: story.more}) : '', next: story.kind === 'first' ? null : next};
  if (story.kind === 'running') return {...base, ...runningView(row, now)};
  if (story.kind === 'ended' || story.kind === 'news') {
    return {...base, key: `run:${story.run.id}`, icon: row.icon, tone: row.tone, title: row.what, detail: row.why ? line(row.why, row.time) : w('finished', {name: row.name, time: row.time}), action: actionOf(row)};
  }
  if (story.kind === 'applying') return {...base, icon: 'spin', tone: 'info', title: apply.title, detail: line(apply.note, apply.timing)};
  if (story.kind === 'blocked') {
    const {icon, tone, title, detail, act} = BLOCKED[story.block];
    return {...base, icon, tone, title: title ? w(title) : stop, detail: w(detail), action: act ? {do: act[0], label: w(act[1])} : null};
  }
  if (story.kind === 'first') return {...base, icon: 'sparkle', tone: 'neutral', title: w('first'), detail: w('firstNote'), action: {do: 'find', label: w('findJobs')}};
  return {...base, icon: 'check-circle', tone: 'neutral', title: day.parts.length ? w('today', {list: day.parts.join(', ')}) : w('nothingToday'),
    detail: day.checked ? w(day.newSince ? 'checkedNews' : 'checked', {when: day.checked}) : ''};
}
/** "3 applications sent" for the quiet day's summary. */
export const sentWords = count => w('sent', {count});
/** The chevron's name: it opens or closes the panel. */
export const toggleWords = open => w(open ? 'close' : 'open');
