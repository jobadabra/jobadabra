// Guard: data — a short Notion dropout is no error for the owner; Notion staying unreachable, and every answer Notion gives that is a failure, still is.
// Why (30 Dec 2026, Sentry JOBADABRA-APP-77, 78, 79): one lost connection in one run sent a warning and an alert.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {notForSentry} from '../../../lib/nameless.js';
import {isDropout, lastAnswerAt, LASTING_MS, stayingUnreachable} from '../../../lib/notion-dropout.js';
import {setFile} from '../../../lib/request-log.js';
import {tellWarning} from '../../../lib/telemetry-handlers.js';

const memory = () => { const files = {}; return {readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }}; };
const DROPPED = 'Job Matches sync skipped: Notion could not be reached';
/** What one finished run with these warnings records, and whether it would reach Sentry. */
function told(storage, warnings, ended = {}) {
  let fields = null;
  tellWarning({telemetry: {record: (kind, given) => { fields = given; }}, storage}, {job: 'src today', seconds: 9}, {code: 0, result: {warnings: warnings.map(message => ({message}))}, ...ended});
  return {...fields, sentry: !notForSentry('run_warning', fields)};
}

test('one run without an answer is counted, not sent to Sentry', () => {
  for (const line of [DROPPED, 'Run history progress skipped: Notion could not be reached', 'Employers & Sources not read: Notion could not be reached',
    'search settings not read from Notion (URLError); using the last copy.', 'Focus could not read Notion; reminder skipped.']) {
    assert.equal(told(memory(), [line]).sentry, false, line);
  }
});

test('an answer from Notion that is a failure is sent at once, as before', () => {
  for (const line of ['Job Matches sync skipped: Notion could not be reached (HTTP 503)', 'Job Matches sync skipped: HTTPError: HTTP Error 401: API token is invalid.',
    'ledger sync skipped: HTTPError: HTTP Error 403: Forbidden', 'funnel update skipped: HTTPError: HTTP Error 404: Not Found', 'interview sweep skipped: HTTPError',
    'Job Matches sync skipped: HTTPError: HTTP Error 429: Too Many Requests', 'search settings not read from Notion (HTTPError); using the last copy.',
    'Focus could not read Notion (HTTP 502); reminder skipped.', 'Job Matches sync skipped: ValueError']) {
    assert.equal(isDropout(line), false, line);
    assert.equal(told(memory(), [line]).sentry, true, line);
  }
});

test('another warning of the same run is still sent, without the dropout', () => {
  const report = told(memory(), [DROPPED, '2 job(s) failed to score']);
  assert.deepEqual([report.sentry, report.warning, report.count], [true, '2 job(s) failed to score', 1]);
});

test('Notion staying unreachable is sent: three runs over an hour or more with no answer between', () => {
  const storage = memory(), start = 1e12;
  const at = (minutes, answeredAt = 0) => stayingUnreachable(storage, {now: start + minutes * 60_000, answeredAt});
  assert.deepEqual([at(0), at(1), at(2)], [false, false, false], 'many runs in a few minutes are one dropout');
  assert.equal(at(61), true);
  assert.equal(at(70, start + 65 * 60_000), false, 'Notion answered since: a new streak');
  assert.equal(at(70 + LASTING_MS / 60_000), false, 'two runs are not three');
  const rare = memory();
  for (const day of [0, 2, 4]) assert.equal(stayingUnreachable(rare, {now: start + day * 86_400_000, answeredAt: 0}), false, 'failures days apart are not one outage');
  assert.equal(stayingUnreachable({readText: () => { throw new Error('x'); }, writeText: () => { throw new Error('x'); }}, {now: start, answeredAt: 0}), true, 'unsure: tell');
});

test('the run that makes the outage lasting reaches Sentry', () => {
  const storage = memory();
  storage.writeText('notion-dropout.json', JSON.stringify({since: Date.now() - LASTING_MS - 1000, last: Date.now() - 1000, runs: 2}));
  setFile(path.join(os.tmpdir(), 'no-such-notion-requests.log'));
  const report = told(storage, [DROPPED]);
  assert.deepEqual([report.sentry, report.warning], [true, DROPPED]);
});

test('the last answer is read from the request log: the newest 2xx line, never a failed one', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-dropout-')), 'notion-requests.log');
  fs.writeFileSync(file, ['2026-01-01T10:00:00.000Z\tapp:x\tGET\tpages/1\t200\t5ms\ttry 1', '2026-01-01T11:00:00.000Z\tapp:x\tGET\tpages/1\t503\t5ms\ttry 1', ''].join('\n'));
  assert.equal(lastAnswerAt(file), Date.parse('2026-01-01T10:00:00.000Z'));
  assert.equal(lastAnswerAt(`${file}.none`), 0);
});

test('a run the computer\'s sleep cut: the plain words count as what a sleep breaks, and it starts no streak', () => {
  const storage = memory();
  const report = told(storage, [DROPPED, 'Run history update skipped: Notion could not be reached'], {slept: true});
  assert.deepEqual([report.aroundSleep, report.sentry], [true, false]);
  assert.equal(storage.readText('notion-dropout.json'), '');
  assert.equal(told(memory(), ['Job Matches sync skipped: HTTPError: HTTP Error 401: x'], {slept: true}).sentry, true, 'a refused token across a sleep is still sent');
});
