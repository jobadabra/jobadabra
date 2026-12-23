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
function runningView({run, kind, name, step, took, queued}) {
  const count = stepCount(run.step), said = count && !/\d/.test(step) ? w('count', count) : '';   // the phrase may hold the numbers already
  return {icon: 'spin', tone: 'info', title: RUNNING[kind] ? w(RUNNING[kind]) : name, detail: line(run.note, step, said, count ? '' : took, queued ? w('queued', {count: queued}) : ''), percent: count?.percent ?? null};
}

/**
 * story: barStory's answer. row: the story's run in words ({run, kind, name, what, icon, tone, time, step, took, queued, rerun, why: what a failed run means for you}); apply: an Apply preparation's own words (batch-card.js);
 * day: today so far ({parts: ["22 new jobs", …], checked: "40 min ago", newSince}); stop: the AI stop's title; next: {name, when} or null.
 * -> {key, icon, tone, title, detail, percent, more, action: {do, label, kind?} | null, next}. `key` changes only when the story does: a count that moves never fades the line.
 */
export function barView(story, {row = null, apply = null, day = null, stop = '', next = null} = {}) {
  const base = {key: `${story.kind}:${story.run?.id ?? story.block ?? ''}`, percent: null, action: null, more: story.more ? w('more', {count: story.more}) : '', next: story.kind === 'first' ? null : next};
  if (story.kind === 'running') return {...base, ...runningView(row)};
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
