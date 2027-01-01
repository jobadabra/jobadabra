// The bottom bar's words for each story (renderer/bar-view.js; owner, 23 Dec 2026): title, detail, one button, progress.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/pages/bar.js';
import {barView} from '../../../renderer/bar-view.js';

const next = {name: 'Find jobs', when: 'Today 20:22'};
const row = (run, more = {}) => ({run, kind: run.kind, name: 'Find jobs', what: '22 new jobs, 4 strong matches', icon: 'search', tone: 'good', time: '16:22', step: '', took: '48 s', queued: 0, rerun: false, why: '', ...more});

test('a running task shows its step, its count and a progress line; without a count, how long it has run', () => {
  const run = {id: 1, kind: 'search', step: 'Scored 40 of 60 job(s)'}, view = barView({kind: 'running', run, more: 1}, {row: row(run, {step: 'Matching jobs', queued: 1}), next});
  assert.deepEqual([view.title, view.detail, view.percent, view.more, view.action], ['Finding jobs', 'Matching jobs · 40 of 60 · 1 queued', 67, '+1 more', null]);
  const mail = {id: 2, kind: 'mail', step: 'Reading 12 emails'};
  assert.equal(barView({kind: 'running', run: mail}, {row: row(mail, {step: 'Reading 12 emails'})}).detail, 'Reading 12 emails · 48 s');
});

test('a count that moves keeps the key, so the line fades only when the story changes', () => {
  const at = step => { const run = {id: 1, kind: 'search', step}; return barView({kind: 'running', run}, {row: row(run, {step: 'Matching jobs'})}).key; };
  assert.equal(at('Scored 40 of 60'), at('Scored 41 of 60'));
  const run = {id: 1, kind: 'search', ok: true, new: 3};
  assert.equal(barView({kind: 'ended', run}, {row: row(run)}).key, barView({kind: 'news', run}, {row: row(run)}).key);
});

test('a finished run has one button that fits it: its jobs, its emails, or another try', () => {
  const act = (run, more) => barView({kind: 'news', run}, {row: row(run, more)}).action;
  assert.equal(act({id: 1, kind: 'search', ok: true, new: 22}).do, 'jobs');
  assert.equal(act({id: 1, kind: 'mail', ok: true, updates: ['a reply']}).do, 'open');
  assert.deepEqual(act({id: 1, kind: 'mail', ok: false}, {rerun: true}), {do: 'rerun', label: 'Run again', kind: 'mail'});
  assert.equal(act({id: 1, kind: 'prepare', ok: true}), null);
  const failed = {id: 1, kind: 'search', ok: false};
  assert.equal(barView({kind: 'news', run: failed}, {row: row(failed, {why: 'The site did not answer.'})}).detail, 'The site did not answer. · 16:22');
});

test('blocked, quiet and first each say what it means for you', () => {
  assert.deepEqual([barView({kind: 'blocked', block: 'ai'}, {stop: 'Your Gemini key reached its limit'})].map(v => [v.title, v.action.do])[0], ['Your Gemini key reached its limit', 'ai']);
  assert.equal(barView({kind: 'blocked', block: 'offline'}).action, null);
  const quiet = day => { const v = barView({kind: 'quiet'}, {day, next}); return [v.title, v.detail]; };
  assert.deepEqual(quiet({parts: ['22 new jobs', '1 application sent'], checked: '40 min ago', newSince: false}), ['Today: 22 new jobs, 1 application sent', 'Checked 40 min ago, nothing new since']);
  assert.deepEqual(quiet({parts: [], checked: '', newSince: false}), ['Nothing new today', '']);
  const first = barView({kind: 'first'}, {next});
  assert.deepEqual([first.action.do, first.next], ['find', null], 'nothing has run yet: the way to start, no schedule');
});

test('every word exists in the seven languages', () => {
  const keys = Object.keys(messages.en).sort();
  assert.deepEqual(Object.keys(messages).sort(), ['de', 'en', 'es', 'fr', 'it', 'ro', 'ru']);
  for (const [locale, words] of Object.entries(messages)) assert.deepEqual(Object.keys(words).sort(), keys, locale);
});

// Why (owner, 1 Jan 2027): "Finding jobs · Starting… · 15 min 52 s" for a run this computer was not doing at all (a row in run history still "Running").
test('a run that is not this computer\'s says so, and one with no step after a minute never says it is starting', () => {
  const start = Date.parse('2027-01-01T21:32:00Z');
  const view = (more, step, after) => {
    const run = {id: 1, kind: 'search', startedAt: new Date(start).toISOString(), step, ...more};
    const v = barView({kind: 'running', run}, {row: row(run, {step, took: '15 min'}), now: start + after});
    return [v.title, v.detail];
  };
  assert.deepEqual(view({}, '', 30_000), ['Finding jobs', 'Starting… · 15 min']);
  assert.deepEqual(view({}, '', 900_000), ['Finding jobs', 'no step reported yet · 15 min']);
  assert.deepEqual(view({}, 'Starting', 900_000), ['Finding jobs', 'no step reported yet · 15 min'], 'the task\'s own first word is not a step');
  assert.deepEqual(view({}, 'Matching jobs', 900_000), ['Finding jobs', 'Matching jobs · 15 min']);
  assert.deepEqual(view({where: 'mac'}, '', 900_000), ['Finding jobs on another device', '15 min']);
  assert.deepEqual(view({where: 'elsewhere'}, 'Running', 30_000), ['Finding jobs on another device', '15 min']);
  assert.deepEqual(view({where: 'mac'}, 'Matching jobs', 900_000), ['Finding jobs on another device', 'Matching jobs · 15 min']);
  assert.deepEqual(view({where: 'cloud'}, '', 900_000), ['Finding jobs on our server', '15 min']);
  assert.deepEqual(view({where: 'cloud'}, 'Matching jobs', 900_000), ['Finding jobs on our server', 'Matching jobs · 15 min']);
  assert.deepEqual(view({where: 'github'}, 'Starting on GitHub…', 900_000), ['Finding jobs', 'Starting on GitHub… · 15 min'], 'a job sent to GitHub keeps its own words');
});

test('a run with no readable start is one just started', () => {
  const run = {id: 3, kind: 'search', step: 'Starting'};
  assert.equal(barView({kind: 'running', run}, {row: row(run, {step: 'Starting', took: ''})}).detail, 'Starting…');
});
