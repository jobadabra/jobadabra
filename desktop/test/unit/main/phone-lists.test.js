// Guard: privacy — without it a salary, a recruiter's message, an answer or a note could reach the phone's copy when somebody adds a field to a job, a step or an application (lib/phone-lists.js). Every name is made up.
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chosenJobs, LIMITS, phoneLists} from '../../../lib/phone-lists.js';

const NOW = Date.parse('2026-12-24T10:00:00Z');
// The owner approved these fields and no others (24 Dec 2026). A new one is their decision, on the design page and on /privacy first.
const FIELDS = {
  top: ['version', 'made', 'language', 'atLeast', 'focus', 'jobs', 'applying'],
  focus: ['kind', 'title', 'company', 'line', 'due', 'tone', 'button', 'link', 'job'],
  jobs: ['id', 'role', 'company', 'place', 'mode', 'fit', 'reason', 'fits', 'check', 'found', 'posted', 'link', 'about', 'saved', 'kit', 'salary', 'contract', 'workload', 'seniority', 'languages', 'technologies', 'does', 'remote', 'visa', 'onCall', 'deadline'],
  applying: ['id', 'role', 'company', 'place', 'fit', 'step', 'section', 'mark', 'sent', 'form'],
};
const SECRET = 'NEVER ON THE PHONE';
const row = (code, more = {}) => ({code, title: 'Office Assistant', company: 'Practice Co', location: 'Bern', work_mode: 'Hybrid', fit: 80, reason: 'Close to your last role.', status: 'unreviewed', url: `https://jobs.example/${code}`, first_seen_at: '2026-12-20T08:00:00Z', posted_at: '2026-12-19',
  fit_detail: {strengths: 'Office work; Bern', gaps: 'No salary stated', evidence: {cv: SECRET}, parts: {compensation: SECRET}}, notes: SECRET, salary: SECRET, cover_letter: SECRET, check: {answers: SECRET}, notion_url: SECRET, ...more});
const step = (more = {}) => ({kind: 'reply', headline: 'Reply to Practice Co', company: 'Practice Co', job: 'Office Assistant', badge: 'Reply today', tone: 'bad', place: 'up_next', done: true, link: 'https://mail.example/1', link_label: 'Open email', job_url: 'https://jobs.example/a', detail: SECRET, meta: [SECRET], page_id: SECRET, ...more});
const form = (id, stage, more = {}) => ({id, stage, section: 'one', line: 'Sign in', title: 'Office Assistant', company: 'Practice Co', location: 'Bern', fit: 80, question: SECRET, answers: SECRET, background: {note: SECRET}, ...more});

test('only the approved fields go in, whatever else the rows hold', () => {
  const lists = phoneLists({jobs: [row('a')], focus: [step()], applying: [form('s1', 'needs')], about: {a: 'You keep the office running.', b: SECRET}, now: NOW});
  assert.deepEqual(Object.keys(lists), FIELDS.top);
  for (const name of ['focus', 'jobs', 'applying']) { assert.equal(lists[name].length, 1); assert.deepEqual(Object.keys(lists[name][0]), FIELDS[name]); }
  assert.ok(!JSON.stringify(lists).includes(SECRET));
  assert.deepEqual([lists.jobs[0].fits, lists.jobs[0].check, lists.jobs[0].about], [['Office work', 'Bern'], ['No salary stated'], 'You keep the office running.']);
  assert.deepEqual([lists.jobs[0].found, lists.jobs[0].posted], ['2026-12-20', '2026-12-19']);
});
test('saved jobs first, then the newest and strongest; decided ones are not there', () => {
  const lists = phoneLists({jobs: [row('old', {first_seen_at: '2026-12-01'}), row('new-weak', {fit: 50}), row('new', {fit: 90}), row('kept', {status: 'saved', first_seen_at: '2026-11-01'}), row('gone', {status: 'dismissed'}), row('sent', {status: 'applied'})], now: NOW});
  assert.deepEqual(lists.jobs.map(one => [one.id, one.saved]), [['kept', true], ['new', false], ['new-weak', false], ['old', false]]);
});
test('Sent holds the last 7 days only; a suggested Focus step is not a step', () => {
  const lists = phoneLists({applying: [form('a', 'sent', {sentAt: '2026-12-23T09:00:00Z'}), form('b', 'sent', {sentAt: '2026-12-10T09:00:00Z'}), form('c', 'sent'), form('d', 'ready'), form('e', 'other')], focus: [step({place: 'suggestions'}), step()], now: NOW});
  assert.deepEqual(lists.applying.map(one => [one.id, one.sent]), [['a', '2026-12-23'], ['d', '']]); assert.equal(lists.focus.length, 1);
});
test('the limits hold, so the copy stays under the size the site takes; a button opens a web page or nothing', () => {
  const long = 'é'.repeat(9000), lists = phoneLists({jobs: Array.from({length: 150}, (_, n) => row(`j${n}`, {reason: long, title: long})), about: Object.fromEntries(Array.from({length: 150}, (_, n) => [`j${n}`, long])),
    focus: Array.from({length: 30}, () => step({link: 'javascript:alert(1)'})), applying: Array.from({length: 130}, (_, n) => form(`s${n}`, 'needs')), now: NOW});
  assert.deepEqual([lists.focus.length, lists.jobs.length, lists.applying.length, lists.jobs.length], [LIMITS.focus, LIMITS.jobs, LIMITS.applying, LIMITS.jobs]);
  assert.ok(lists.jobs[0].about.length >= 1000 && lists.jobs[0].about.length < LIMITS.about, 'a hundred long postings are trimmed to fit');
  assert.equal(lists.focus[0].link, '');
  assert.ok(Buffer.byteLength(JSON.stringify(lists)) <= LIMITS.copy, `${Buffer.byteLength(JSON.stringify(lists))} bytes`);
});

test('what the posting itself says comes along, by name; the person\'s own salary wishes never do', () => {
  const match = {url: 'https://jobs.example/a', salary: '60-70k CHF', contract: 'Permanent', workload: '80-100%', seniority: 'Mid', languages: ['English', 'German +'], technologies: 'SAP, Excel', responsibilities: 'Run the desk\nBook rooms', remote_scope: 'Switzerland', visa: 'No sponsorship', on_call: 'No', deadline: '2027-01-31', reason: SECRET, notes: SECRET, recruiter: SECRET};
  const [one] = phoneLists({jobs: [row('a', {kit: true})], matches: [match], now: NOW}).jobs;
  assert.deepEqual([one.salary, one.contract, one.workload, one.seniority, one.languages, one.technologies, one.does, one.remote, one.visa, one.onCall, one.deadline, one.kit],
    ['60-70k CHF', 'Permanent', '80-100%', 'Mid', 'English, German (a plus)', 'SAP, Excel', ['Run the desk', 'Book rooms'], 'Switzerland', 'No sponsorship', 'No', '2027-01-31', true]);
  assert.ok(!JSON.stringify(one).includes(SECRET));
});
test('a short posting goes whole beside long ones: only the longest are trimmed', () => {
  const jobs = Array.from({length: 100}, (_, n) => row(`j${n}`)), about = Object.fromEntries(jobs.map((job, n) => [job.code, 'é'.repeat(n < 50 ? 3000 : 12000)]));
  const lists = phoneLists({jobs, about, now: NOW}), sizes = lists.jobs.map(one => one.about.length);
  assert.equal(sizes.filter(size => size === 3000).length, 50);
  assert.ok(sizes.filter(size => size > 3000).every(size => size > 5000), `${Math.max(...sizes)}`);
  assert.ok(Buffer.byteLength(JSON.stringify(lists)) <= LIMITS.copy);
});
test('the digest minimum goes along, for what Always on found and this computer has not seen', () => {
  assert.deepEqual([phoneLists({atLeast: 65, now: NOW}).atLeast, phoneLists({now: NOW}).atLeast, phoneLists({atLeast: 'x', now: NOW}).atLeast], [65, 50, 50]);
});
test('a row with no score card takes why it fits from the stored match', () => {
  const [one] = phoneLists({jobs: [row('a', {fit_detail: null})], matches: [{url: 'https://jobs.example/a', fit_detail: {strengths: 'Kubernetes; Bern', gaps: 'No salary'}}], now: NOW}).jobs;
  assert.deepEqual([one.fits, one.check], [['Kubernetes', 'Bern'], ['No salary']]);
});
test('the copy is never over the size: when cutting postings is not enough, the lines and then the facts of the weakest jobs go, and no job does', () => {
  const long = '🛠'.repeat(400), listed = Array.from({length: 20}, () => long).join('\n');
  const jobs = Array.from({length: 100}, (_, n) => row(`j${n}`, {fit: n, title: long, company: long, location: long, reason: long, fit_detail: {strengths: Array(8).fill(long).join('; '), gaps: Array(8).fill(long).join('; ')}}));
  const matches = jobs.map(one => ({url: one.url, salary: long, languages: long, technologies: long, responsibilities: listed, remote_scope: long, visa: long, on_call: long}));
  const about = Object.fromEntries(jobs.map(one => [one.code, long]));
  const lists = phoneLists({jobs, matches, about, applying: Array.from({length: 100}, (_, n) => form(`s${n}`, 'needs', {title: long, company: long, location: long, line: long})), focus: Array.from({length: 20}, () => step({headline: long, company: long, job: long})), now: NOW});
  assert.ok(Buffer.byteLength(JSON.stringify(lists)) <= LIMITS.copy, `${Buffer.byteLength(JSON.stringify(lists))} bytes`);
  assert.deepEqual([lists.jobs.length, lists.applying.length], [100, 100]);
  assert.deepEqual(Object.keys(lists.jobs[0]), FIELDS.jobs);
});
test('the facts leave the weakest jobs first', () => {
  const long = '🛠'.repeat(400);
  const jobs = Array.from({length: 100}, (_, n) => row(`j${n}`, {fit: n, title: long, company: long, location: long, reason: long, fit_detail: {strengths: Array(3).fill(long).join('; '), gaps: Array(3).fill(long).join('; ')}}));
  const matches = jobs.map(one => ({url: one.url, salary: long, languages: long, technologies: long, responsibilities: Array(12).fill(long), remote_scope: long, visa: long, on_call: long}));
  const lists = phoneLists({jobs, matches, now: NOW}), held = lists.jobs.filter(one => one.salary).map(one => one.fit), gone = lists.jobs.filter(one => !one.salary).map(one => one.fit);
  assert.ok(held.length && gone.length, `${held.length} kept, ${gone.length} without`);
  assert.ok(Math.min(...held) > Math.max(...gone));
});

// Why (1 Jan 2027): the phone dropped every step with a Done button (Reply, Offer, Book the call, Follow up): the test above was written with `done` meaning "finished". This one takes the engine's own output.
test('the phone gets the same steps as the Mac\'s Up next, from what the engine really writes', () => {
  const made = `
import json
from datetime import datetime, timedelta, timezone
from src import focus
from src.ai import meanings
meanings.asks_to_book = lambda note: 'Booking link' in note
now = datetime(2027, 1, 4, 10, tzinfo=timezone.utc)
ago = lambda hours: (now - timedelta(hours=hours)).isoformat()
job = lambda key, company, stage, **more: {'id': key, 'title': 'Office Assistant', 'company': company, 'stage': stage, 'url': 'https://jobs.example/' + key, **more}
rows = [job('a', 'Reply Co', 'Applied'), job('b', 'Offer Co', 'Offer'), job('c', 'Book Co', 'Screening'), job('d', 'Quiet Co', 'Applied'),
        job('e', 'Interview Co', 'Interview scheduled', next_interview=(now + timedelta(hours=30)).isoformat())]
said = lambda key, kind, hours, note='': {'id': 'e' + key, 'app_id': key, 'kind': kind, 'at': ago(hours), 'note': note, 'source_id': 'm' + key, 'source': 'Gmail'}
events = [said('a', 'Reply received', 3, 'They wrote'), said('b', 'Offer', 4), said('c', 'Reply received', 5, 'Booking link: https://book.example/x'), said('d', 'Replied', 48)]
print(json.dumps(focus.build(rows, events, now=now, gmail=True)['items']))
`;
  const home = mkdtempSync(path.join(tmpdir(), 'phone-focus-'));
  const run = spawnSync(process.env.JOBADABRA_CHECK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', made],
    {cwd: fileURLToPath(new URL('../../../..', import.meta.url)), encoding: 'utf8', env: {...process.env, JOBADABRA_DATA_DIR: home, CONFIG_DIR: home, PYTHONUTF8: '1'}});
  rmSync(home, {recursive: true, force: true});
  assert.equal(run.status, 0, run.stderr);
  const items = JSON.parse(run.stdout), upNext = items.filter(item => item.place === 'up_next');
  const sent = phoneLists({focus: items, now: NOW}).focus;
  assert.deepEqual(upNext.map(item => item.kind).sort(), ['book', 'follow_up', 'offer', 'prepare', 'reply']);
  assert.deepEqual(sent.map(one => [one.kind, one.title]), upNext.map(item => [item.kind, item.headline]));
  assert.deepEqual(sent.filter(one => one.kind === 'book').map(one => [one.button, one.link]), [['Open booking link', 'https://book.example/x']]);
});
// The same three cases as the account copy's builder (jobadabra-web test/unit/api/store-phone.test.js), so the two cannot drift.
const SHARES = [{saved: 89, unsaved: 368, gives: [89, 30]}, {saved: 120, unsaved: 50, gives: [120, 30]}, {saved: 0, unsaved: 140, gives: [0, 100]}];
test('saved jobs never take every place: new matches keep at least 30, the strong ones first, inside the first 100', () => {
  for (const {saved, unsaved, gives} of SHARES) {
    const jobs = [...Array.from({length: saved}, (_, n) => row(`s${n}`, {status: 'saved'})),
      ...Array.from({length: unsaved}, (_, n) => row(`n${n}`, {fit: n < 5 ? 90 : 10, first_seen_at: n < 5 ? '2026-12-01' : '2026-12-23'}))];
    const got = phoneLists({jobs, now: NOW}).jobs, count = (list, kept) => list.filter(one => one.saved === kept).length;
    assert.deepEqual([count(got, true), count(got, false)], gives, `${saved} saved, ${unsaved} new`);
    assert.equal(count(got.slice(0, 100), false), Math.min(gives[1], Math.max(30, 100 - saved)), 'a phone that keeps the first 100 still gets the new ones');
    assert.equal(got.filter(one => !one.saved && one.fit === 90).length, Math.min(unsaved, 5), 'an older strong match is not pushed out by newer weak ones');
    assert.ok(got.filter(one => !one.saved).slice(0, Math.min(unsaved, 5)).every(one => one.fit === 90), 'strong ones come first');
  }
});
// The account copy's builder reads the same file (jobadabra-web), so both choose the same jobs in the same order. The order the store or the window holds them in does not count.
test('needs-you question rows carry their count and go fewest first; other rows keep their place', () => {
  const rows = [['q6', 'answer', 6], ['r', 'restart'], ['q1', 'answer', 1], ['none', 'answer'], ['q2', 'answer', 2]].map(([id, section, count]) => ({...form(id, 'needs'), section, ...(count && {count})}));
  assert.deepEqual(phoneLists({applying: rows, now: NOW}).applying.map(one => [one.id, one.count]), [['q1', 1], ['r', undefined], ['q2', 2], ['q6', 6], ['none', undefined]]);
});
test('the shared list: which jobs go to the phone, and in what order', () => {
  const {cases} = JSON.parse(readFileSync(fileURLToPath(new URL('../../fixtures/phone-jobs-order.json', import.meta.url)), 'utf8'));
  for (const {name, jobs, order} of cases) {
    const rows = jobs.map(job => row(job.code, {url: job.url, status: job.saved ? 'saved' : 'unreviewed', fit: job.fit, first_seen_at: job.day}));
    for (const given of [rows, [...rows].reverse()]) assert.deepEqual(chosenJobs(given).map(one => one.url), order, name);
  }
});
test('130 jobs with the longest postings fit the copy, and every one still says why it fits and what it asks', () => {
  for (const letter of ['e', '語']) {   // one and three bytes
    const words = most => `${letter.repeat(7)} `.repeat(Math.ceil(most / 8)).slice(0, most);
    const jobs = Array.from({length: 200}, (_, n) => row(`j${n}`, {status: n < 100 ? 'saved' : 'unreviewed', reason: words(200), fit_detail: {strengths: words(40), gaps: words(60)}}));
    const matches = jobs.map(one => ({code: one.code, salary: words(20), technologies: [words(10), words(10)], responsibilities: [words(100), words(100), words(100)]}));
    const lists = phoneLists({jobs, matches, about: Object.fromEntries(jobs.map(one => [one.code, words(LIMITS.about)])), applying: Array.from({length: 100}, (_, n) => form(`s${n}`, 'needs')), now: NOW});
    assert.ok(Buffer.byteLength(JSON.stringify(lists)) <= LIMITS.copy);
    assert.equal(lists.jobs.length, LIMITS.jobs + LIMITS.newJobs);
    assert.ok(lists.jobs.every(one => one.about.length >= 1000 && one.reason && one.fits.length && one.check.length && one.does.length === 3 && one.salary && one.technologies));
  }
});
test('codes are ordered letter by letter, not by the language of this computer', () => {
  const real = String.prototype.localeCompare;
  String.prototype.localeCompare = function (other) { return real.call(this, other, 'da'); };
  try { assert.deepEqual(chosenJobs([row('b0000000'), row('aa000000'), row('ab000000')]).map(one => one.code), ['aa000000', 'ab000000', 'b0000000']); } finally { String.prototype.localeCompare = real; }
});
