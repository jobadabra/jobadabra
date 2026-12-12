// The employer finder inside Find jobs (lib/search-steps.js): when a search carries it, and that it stays quiet there: no history row, no message, no warning of the search's.
import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutDue, searchSteps} from '../../../lib/search-steps.js';
import {runWarned} from '../../../renderer/run-status.js';

const storage = (settings = {}) => ({settings: () => ({aiEngine: 'cli', ...settings}), saveSettings: patch => Object.assign(settings, patch), secret: () => ''});
const stale = () => new Date(Date.now() - 2 * 86400000).toISOString();   // clock: relative two days before the press, whenever this runs
const justNow = () => new Date().toISOString();   // clock: relative the step compares "today" with a stamp made a moment ago, whenever this runs

// Owner, 12 Dec 2026: "should we have More employers as a separate action/task? Shouldn't it happen inside Find jobs or in the background without informing the user?"
test('the finder has no run of its own: a scheduled search carries it for an install that had it on a schedule, at that pace; GitHub never does', () => {
  const ago = hours => new Date(Date.now() - hours * 3600000).toISOString();   // clock: relative the finder's pace is counted from now
  assert.equal(scoutDue({}, 'schedule'), false, 'a new install: off, the shared employer list covers it');
  assert.equal(scoutDue({schedule: {scout: 'daily'}, lastScoutAt: ago(25)}, 'schedule'), true);
  assert.equal(scoutDue({schedule: {scout: 'daily'}, lastScoutAt: ago(23)}, 'schedule'), false);
  assert.equal(scoutDue({schedule: {scout: 'weekly'}, lastScoutAt: ago(48)}, 'schedule'), false);
  assert.equal(scoutDue({schedule: {scout: 'weekly'}, lastScoutAt: ago(169)}, 'schedule'), true);
  assert.equal(scoutDue({cloud: {repo: 'x/y'}}, 'you'), false);
  assert.equal(scoutDue({}, 'first'), true);
});

test('the finder inside Find jobs is quiet: no history row, no message, its warnings are details of the log, and the run says only how many employers it found', async () => {
  const lines = [];
  let args = null;
  const play = found => searchSteps(storage({lastScoutAt: stale()}), line => lines.push(line), 'run', 'you', async (_storage, given, onLine) => {
    if (given[1] !== 'scout') return {code: 0, result: {}};
    args = given;
    for (const line of ['Scout: checked 6 of 15: Acme', 'Warning: Wikidata companies in Switzerland skipped (HTTPError: HTTP Error 500)', 'AI limit reached: 1280 item(s) not judged', ...(found ? [`New employers to watch: ${found}`] : [])]) onLine(line);
    return {code: 0, result: {}};
  });
  assert.equal((await play(12)).newEmployers, 12);
  assert.ok(args.includes('--in-search') && !args.includes('--send') && !args.includes('--log-run'), args.join(' '));
  assert.ok(lines.some(line => line.includes('Wikidata companies in Switzerland')), 'the log keeps what went wrong, for us');
  assert.ok(lines.includes('Scout: checked 6 of 15: Acme'), 'its progress still moves the bar');
  assert.equal(runWarned({kind: 'search', ok: true, log: lines}), false, 'the search is not "with warnings" for it');
  assert.equal(runWarned({kind: 'search', ok: true, log: ['Warning: Notion is busy']}), true, 'positive control: the search\'s own warning still counts');
  assert.equal((await play(0)).newEmployers, 0);
  const without = await searchSteps(storage({lastScoutAt: justNow()}), () => {}, 'run', 'you', async () => ({code: 0, result: {}}));
  assert.equal(without.newEmployers, undefined, 'it did not run: the record does not say it did');
});
