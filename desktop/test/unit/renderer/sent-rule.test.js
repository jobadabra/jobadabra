// Guard: data — the app's "was it sent" rule answers the shared fixture as the weekly report does (tests/fixtures/sent-records.json, src/sent.py).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const {isSent} = await import('../../../renderer/jobs-view.js');
const {justSent} = await import('../../../renderer/pages/applying-page.js');
const {coveredDays, weeklyCardOf} = await import('../../../renderer/reports-view.js');

const fixture = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/sent-records.json', import.meta.url), 'utf8'));
const jobs = fixture.records.map(record => ({...record, url: `https://jobs.example.com/${record.id}`}));

test('the Applied card and Just sent call the same applications sent as the report does', () => {
  for (const job of jobs) assert.equal(isSent(job), job.sent, job.id);
  const now = Date.parse(`${fixture.today}T12:00:00Z`);
  const shown = justSent(jobs, now);
  assert.ok(shown.every(job => job.sent), 'only sent applications');
  for (const job of jobs.filter(each => each.week)) assert.ok(shown.includes(job), `${job.id} is in the report's week, so Just sent lists it`);
});

test('a saved report names the days it counted: stored ones, else the eight days of the older code', () => {
  const stored = {day: '2026-12-21', fields: {data: JSON.stringify({period: {from: '2026-12-15', to: '2026-12-21'}})}};
  assert.match(coveredDays(stored), /15.*–.*21/);
  assert.match(coveredDays({day: '2026-12-21', fields: {}}), /14.*–.*21/);
  assert.match(coveredDays({day: '2026-12-21', fields: {data: 'not json'}}), /14.*–.*21/);
});

test('a report saved with its counts as code is shown in words; the stored line is not changed', () => {
  const line = "Applications: 9 total; outcomes {'Rejected': 3}; Replies: {'Replied': 2}; none {}";
  const week = {title: 'T', groups: [{title: 'Numbers', lines: [line]}]};
  assert.equal(weeklyCardOf(week).extra[0].lines[0].text, 'Applications: 9 total; outcomes 3 rejected; Replies: 2 replied; none none');
  assert.equal(week.groups[0].lines[0], line);
});
