// Guard: safety — without it the practice app (which runs Full automation, Submit included) could start on a person's real data folder, ship in an installer, or hold a job on a real employer's name.
// Spec docs/superpowers/specs/2026-11-07-practice-jobs-design.md: practice is dev-only, on a throwaway temp folder, with jobs on names the IANA keeps for examples.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {everyRealDataFolder} from '../../../lib/app-identity.js';
import {caughtFor, practiceLedger} from '../../../lib/practice-mode.js';
import {FOLDER, practiceRefusal} from '../../../practice/gate.js';
import {PRACTICE_CASES, practiceJobs, reservedHost} from '../../../practice/jobs.js';

const desktop = path.resolve(import.meta.dirname, '..', '..', '..');

test('practice starts only on its own throwaway folder in the temp folder, never on a real data folder', () => {
  const tmp = os.tmpdir();
  assert.equal(practiceRefusal(path.join(tmp, FOLDER)), '');
  assert.match(practiceRefusal(''), /no folder/);
  assert.match(practiceRefusal('jobadabra-practice'), /no folder/);
  assert.match(practiceRefusal(path.join(tmp, 'other')), /must be/);
  assert.match(practiceRefusal(path.join(tmp, FOLDER, 'sub')), /must be/);
  for (const real of everyRealDataFolder().filter(folder => path.isAbsolute(folder))) {   // the other OS's folder is not a path here
    assert.match(practiceRefusal(real), /real data folder/);
    assert.match(practiceRefusal(path.join(real, 'x')), /real data folder/);
    // even a "temp folder" that is a real one (a test names it) is refused
    assert.match(practiceRefusal(path.join(real, FOLDER), {tmp: real}), /real data folder/);
  }
});

test('practice is not in the installer and nothing the installer ships imports it', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.some(entry => /practice/i.test(entry)), false, 'build.files lists practice');
  assert.match(pkg.scripts.practice, /practice\/launch\.mjs/);
  const shipped = [...pkg.build.files.filter(entry => entry.endsWith('/**')).map(entry => entry.slice(0, -3)), ...['start.js', 'main.js']];
  const walk = target => (fs.statSync(target).isDirectory() ? fs.readdirSync(target).flatMap(name => walk(path.join(target, name))) : /\.(c|m)?js$/.test(target) ? [target] : []);
  const files = shipped.filter(entry => entry !== 'shared' && fs.existsSync(path.join(desktop, entry))).flatMap(entry => walk(path.join(desktop, entry)));
  assert.ok(files.length > 50);
  const importers = files.filter(file => /\b(?:from|import|require)\s*\(?\s*['"][^'"]*practice\//.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(importers.map(file => path.relative(desktop, file)), []);
});

test('every practice job is a recorded form with a submit control on a name only examples use', () => {
  assert.equal(reservedHost('jobs.example.com'), true);
  assert.equal(reservedHost('careers.wall.example'), true);
  assert.equal(reservedHost('x.example.test'), true);
  for (const real of ['jobs.lever.co', 'jobs.ashbyhq.com', 'jobs.example.ch', 'example.com.evil.io', 'myexample.com']) assert.equal(reservedHost(real), false, real);
  const jobs = practiceJobs();   // throws for a missing case, a page without a form + submit control, or a host that is not reserved
  assert.equal(jobs.length, PRACTICE_CASES.length);
  assert.equal(new Set(jobs.map(job => job.name)).size, jobs.length);
  assert.equal(new Set(jobs.map(job => job.url)).size, jobs.length);
  for (const job of jobs) assert.equal(reservedHost(new URL(job.url).host), true, job.url);
});

test('every practice job is saved with a posting long enough for the app to write an application', async () => {
  const {allPracticeJobs, seedPracticeJobs} = await import('../../../practice/jobs.js');
  const {addKitJob, DESCRIPTION_SECTION} = await import('../../../e2e/lib/seed-data.mjs');
  const minimum = Number(fs.readFileSync(path.join(desktop, '..', 'src', 'ai', 'prep.py'), 'utf8').match(/^MIN_ROLE = (\d+)/m)[1]);
  const jobs = allPracticeJobs(), postings = new Map(), stages = new Set();
  const data = async (entity, method, given) => {
    if (method === 'create') { stages.add(given.stage); return {id: given.job.url}; }
    if (method === 'set_section' && given.name === DESCRIPTION_SECTION) postings.set(given.app_id, given.markdown);
    return null;
  };
  await seedPracticeJobs({store: 'sqlite', data}, jobs, addKitJob);
  assert.deepEqual([...stages], ['Saved']);
  for (const job of jobs) assert.ok((postings.get(job.url) || '').length >= minimum, `${job.name}: no posting the app can read`);
});

test('the practice banner and caught-submission view exist only in the launcher-started dev app: no variable, a packaged app, or a non-e2e app is not a practice run', () => {
  const ledger = path.join(os.tmpdir(), 'x.jsonl');
  assert.equal(practiceLedger({JOBADABRA_E2E: '1', JOBADABRA_PRACTICE_LEDGER: ledger}, false), ledger);
  assert.equal(practiceLedger({JOBADABRA_E2E: '1', JOBADABRA_PRACTICE_LEDGER: ledger}, true), '', 'a packaged app ignores the variable');
  assert.equal(practiceLedger({JOBADABRA_PRACTICE_LEDGER: ledger}, false), '', 'not the e2e-mode app the launcher starts');
  assert.equal(practiceLedger({JOBADABRA_E2E: '1'}, false), '');
  assert.deepEqual(caughtFor('', 'https://jobs.example.com/a'), []);
});

test('caughtFor returns only the job\'s own submissions, newest first, and survives a half-written ledger', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-practice-ledger-read-'));
  try {
    const file = path.join(dir, 'caught.jsonl');
    const row = (host, pathname, name) => JSON.stringify({at: name, host, path: pathname, how: 'submit', fields: [['name', name]], posted: false});
    fs.writeFileSync(file, [row('jobs.example.com', '/a', 'first'), row('jobs.example.com', '/b', 'other job'), row('jobs.example.com', '/a', 'second'), '{"half'].join('\n'));
    assert.deepEqual(caughtFor(file, 'https://jobs.example.com/a').map(entry => entry.at), ['second', 'first']);
    assert.deepEqual(caughtFor(file, 'https://other.example.com/a'), []);
    fs.appendFileSync(file, '\n' + JSON.stringify({at: 'third', host: 'jobs.example.com', path: '/form-page', job: 'https://jobs.example.com/a', how: 'submit', fields: []}));
    assert.deepEqual(caughtFor(file, 'https://jobs.example.com/a').map(entry => entry.at), ['third', 'second', 'first'], 'an entry names its job when the form was on another page');
    assert.deepEqual(caughtFor(path.join(dir, 'missing.jsonl'), 'https://jobs.example.com/a'), []);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});

test('Jobadabra\'s own browser takes the practice host map only in the launcher-started dev app, and then reaches the practice server and no other address', async () => {
  const {practiceSwitches, command} = await import('../../../lib/page-browser/index.js');
  const {hostRulesFor} = await import('../../../practice/server.js');
  const {allPracticeJobs, OWN_CASES} = await import('../../../practice/jobs.js');
  const rule = `--host-resolver-rules=${hostRulesFor(['jobs.practice-check.example'], 4443)}`, args = JSON.stringify([rule, '--ignore-certificate-errors', '--proxy-server=evil.test:1', '--remote-debugging-port=9']);
  assert.deepEqual(practiceSwitches({env: {JOBADABRA_E2E: '1', JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: args}, packaged: false}), [rule, '--ignore-certificate-errors'], 'only the host map and the test certificate, never a proxy or a port');
  assert.deepEqual(practiceSwitches({env: {JOBADABRA_E2E: '1', JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: args}, packaged: true}), [], 'a packaged app ignores it');
  assert.deepEqual(practiceSwitches({env: {JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: args}, packaged: false}), [], 'not the e2e-mode app the launcher starts');
  assert.match(rule, /MAP \* ~NOTFOUND , EXCLUDE 127\.0\.0\.1 , EXCLUDE localhost$/, 'every other name fails to resolve');
  assert.equal(command({execPath: 'e', packaged: true, desktop: 'd', folder: 'f', switches: []})[1].some(arg => arg.startsWith('--host-resolver')), false);
  // The practice check job: made up, on reserved names only, its check a plain box of practice's own (no provider's name or script).
  const own = allPracticeJobs().filter(job => OWN_CASES.some(([name]) => name === job.name));
  assert.equal(own.length, 1);
  const dir = path.join(desktop, 'practice', 'cases', 'practice-check'), item = JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8'));
  for (const page of item.pages) assert.equal(reservedHost(new URL(page.url).host), true, page.url);
  const html = item.pages.map(page => fs.readFileSync(path.join(dir, page.file), 'utf8')).join('\n');
  assert.doesNotMatch(html, /<script[^>]+src=|recaptcha|hcaptcha|turnstile|cloudflare|google|arkose|funcaptcha/i, 'no provider\'s name or script');
  assert.match(html, /Practice check/);
});
