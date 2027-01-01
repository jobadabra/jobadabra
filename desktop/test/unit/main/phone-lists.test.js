// Guard: privacy — without it a salary, a recruiter's message, an answer or a note could reach the phone's copy when somebody adds a field to a job, a step or an application (lib/phone-lists.js). Every name is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LIMITS, phoneLists} from '../../../lib/phone-lists.js';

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
const step = (more = {}) => ({kind: 'reply', headline: 'Reply to Practice Co', company: 'Practice Co', job: 'Office Assistant', badge: 'Reply today', tone: 'bad', place: 'up_next', done: false, link: 'https://mail.example/1', link_label: 'Open email', job_url: 'https://jobs.example/a', detail: SECRET, meta: [SECRET], page_id: SECRET, ...more});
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
test('Sent holds the last 7 days only; a done or suggested Focus step is not a step', () => {
  const lists = phoneLists({applying: [form('a', 'sent', {sentAt: '2026-12-23T09:00:00Z'}), form('b', 'sent', {sentAt: '2026-12-10T09:00:00Z'}), form('c', 'sent'), form('d', 'ready'), form('e', 'other')], focus: [step({done: true}), step({place: 'suggestions'}), step()], now: NOW});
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
