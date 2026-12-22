// Reports → Form fills, its reading of one agent run (renderer/form-fills-view.js), fed by each producer's OWN writer: the extension's
// runRecord (shared/app-core/extension.js) and an Apply with Claude session's numbers (lib/session-stats.js plain). A shape change on either
// side fails here, so both paths keep the screen's features (the field table, Left for you, steps / timeline, numbers, outcome).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {shortDay} from '../../../renderer/date.js';
import * as stats from '../../../lib/session-stats.js';
import {changedFields, countsOf, durationOf, fieldsOf, filterJobs, jobsOfRuns} from '../../../renderer/form-fills-jobs.js';
import {runRecord} from '../../../shared/app-core/extension.js';
import {agentOf, learnings, leftForYou, listLine, outcomeTone, sessionNumbers, steps, summary, timeline} from '../../../renderer/form-fills-view.js';

const fill = {url: 'https://boards.greenhouse.io/acme/jobs/1', started: '2026-10-09T10:00:00Z', ended: '2026-10-09T10:03:00Z', fields: 2, unfilled: 1, kit: true,
  todo: ['Portfolio'], trace: [{label: 'Email', required: true, source: 'your details', outcome: 'filled', reason: 'typed'},
    {label: 'Portfolio', required: true, source: '', outcome: 'skipped', reason: 'no answer', low: 'low confidence'}],
  debug: {steps: [{step: 'read form', ms: 1500}]}};
const fromExtension = {id: 'r1', ...runRecord(fill, {title: 'Engineer', company: 'Acme'})};
const session = {url: 'https://acme.example/apply', outcome: 'submitted', startedAt: '2026-10-09T10:00:00.000Z', decidedAt: '2026-10-09T10:20:00.000Z',
  events: [{at: '2026-10-09T10:00:00.000Z', status: 'working'}, {at: '2026-10-09T10:15:00.000Z', status: 'ready'}]};
const {outcome, ...numbers} = stats.plain(session, {now: Date.parse('2026-10-09T10:20:00Z')});
const fromSession = {id: 'r2', url: session.url, ats: 'Claude', outcome, learnings: '', fields: {...numbers, agent: 'Claude', job: 'Lead', company: 'Acme'}};

test('an extension fill: outcome, field table with source and low confidence, Left for you, steps, learnings', () => {
  const s = summary(fromExtension);
  assert.deepEqual([s.title, s.company, s.agent, s.outcome, s.tone, s.fields, s.left], ['Engineer', 'Acme', 'Extension', 'Needs input', 'warn', 2, 1]);
  assert.deepEqual(fieldsOf(fromExtension).map(row => [row.label, row.required, row.source, row.filled, row.low]),
    [['Email', true, 'your details', true, false], ['Portfolio', true, '', false, true]]);
  assert.deepEqual(leftForYou(fromExtension), ['Portfolio']);
  assert.deepEqual(steps(fromExtension), [{step: 'read form', seconds: 1.5}]);
  assert.ok(learnings(fromExtension)[0].startsWith('1 left'));
  assert.deepEqual(timeline(fromExtension), []);
});

test('an Apply with Claude session: outcome, its numbers and its status timeline; no field table needed', () => {
  const s = summary(fromSession);
  assert.equal(s.agent, 'Claude session');
  assert.equal(s.outcome, 'Submitted');
  assert.equal(s.tone, 'good');
  assert.deepEqual(timeline(fromSession), ['10:00:00 working', '10:15:00 ready']);
  const labels = sessionNumbers(fromSession).map(([label]) => label);
  assert.ok(labels.includes('Working') && labels.includes('Times asked'), labels.join());
  assert.deepEqual(fieldsOf(fromSession), []);
});

test('the job filter and the tones', () => {
  const groups = jobsOfRuns([fromExtension, {...fromSession, url: 'https://acme.example/other'}]);
  assert.deepEqual(filterJobs(groups, {outcome: 'Needs input'}).map(group => group.last.id), ['r1']);
  assert.deepEqual(filterJobs(groups, {text: 'lead'}).map(group => group.last.id), ['r2']);
  assert.equal(outcomeTone('Ready'), 'good');
  assert.equal(outcomeTone('Cancelled'), 'neutral');
  assert.equal(agentOf({ats: 'Claude', fields: {}}), 'Claude session');
  assert.equal(summary({url: 'https://www.acme.example/x', fields: {}}).title, 'acme.example');   // a fill of an untracked job
});

test('the tab\'s meta line: how many, how many wait for you, the latest day; "N of M" while filtered', () => {
  const runs = [{outcome: 'Ready', created_at: '2026-10-09T11:12:00Z'}, {outcome: 'Needs input', created_at: '2026-10-08T17:40:00Z'},
    {outcome: 'Submitted', created_at: '2026-10-07T13:02:00Z'}];
  assert.equal(listLine(runs), `3 form fills · 1 needs input · latest ${shortDay('2026-10-09T11:12:00Z')}`);
  assert.equal(listLine(runs, runs.slice(0, 1)), `1 of 3 form fills · 1 needs input · latest ${shortDay('2026-10-09T11:12:00Z')}`);
  assert.equal(listLine([]), '0 form fills');
});

test('withTimeout: a quick answer passes, a read that never answers becomes an error', async () => {
  const {withTimeout} = await import('../../../renderer/form-fills-view.js');
  assert.deepEqual(await withTimeout(Promise.resolve({runs: []}), 50), {runs: []});
  assert.deepEqual(await withTimeout(new Promise(() => {}), 20), {error: 'no answer after 0.02 s'});
});

const run = (id, at, rows, extra = {}) => ({id, url: 'https://jobs.example/acme/7?src=x', outcome: 'Ready', fields: {job: 'a1b2c3d4-0000-4000-8000-abcdefabcdef', started: at, ended: at.replace(':00Z', ':52Z'), data: {fields: rows}}, ...extra});
const row = (label, outcome, value, required = true) => ({label, outcome, value, required});

test('one row per job, newest try first, named from the job the window has and never by an id', () => {
  const runs = [run('old', '2026-10-09T10:00:00Z', []), run('new', '2026-10-09T11:00:00Z', [])];
  const [group, ...rest] = jobsOfRuns(runs, [{url: 'https://jobs.example/acme/7', title: 'SRE', company: 'Acme'}]);
  assert.deepEqual([rest.length, group.count, group.last.id, group.title, group.company], [0, 2, 'new', 'SRE', 'Acme']);
  assert.equal(jobsOfRuns(runs)[0].title, 'jobs.example');
  assert.equal(summary(runs[0]).title, 'jobs.example', 'the relation id is never a name (A185)');
});

test('what changed since the try before; an empty optional box is said apart from a required one', () => {
  const before = run('a', '2026-10-09T10:00:00Z', [row('Permit', 'left'), row('Salary', 'filled', '1'), row('Portfolio', 'left', null, false), row('Email', 'filled', 'a@b.example')]);
  const after = run('b', '2026-10-09T11:00:00Z', [row('Permit', 'filled', 'B'), row('Salary', 'filled', '2'), row('Portfolio', 'left', null, false), row('Email', 'filled', 'a@b.example')]);
  assert.deepEqual(changedFields(after, before).map(one => one.mark), ['new', 'changed', 'still', '']);
  assert.deepEqual(changedFields(before).map(one => one.mark), ['', '', '', '']);
  assert.deepEqual(countsOf(after), {filled: 3, all: 4, optionalLeft: 1});
  assert.equal(countsOf(before).optionalLeft, 0, 'a required box is empty: not an optional story');
  assert.equal(durationOf(after), '52 s');
});
