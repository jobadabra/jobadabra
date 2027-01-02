/* global document, window */
// Every read verdict gives its own chip on Jobs after Check, layer 2: the app's demo window on fictional jobs whose "form read" is named per job (settings.demoTriageReads, lib/demo.js; the real
// read is the hidden browser's). Moved from the apply e2e step "each read verdict gives its own chip on Jobs after Check, with no fill, session or hidden page left" (R3, 1 Nov 2026).
// The five reads are what lib/triage-read.js readFromJudge makes of the judge's answers (plain form with every answer saved, with an unsaved one, bot check, login wall, account to create);
// each must show ITS chip (label and reason from renderer/apply-triage-pick.js) after one Check, the dialog must list all five results, and the demo logs no blocked action (no applyOne, kit press through Apply readiness or sessionReopen) during the Check.
// The coverage of ALL verdicts (every combination of the reader's flags reaches a chip mode) is the first test, the pure half of the old step. The real read in the hidden browser
// (nothing filled or sent, the tab closed) is NOT here: it stays in e2e (apply-read-steps.mjs), a safety step.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {readFromJudge} from '../../lib/triage-read.js';
import {modeOfRead} from '../../renderer/apply-triage-mode.js';
import {CHIPS} from '../../renderer/apply-triage-pick.js';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const plain = {botCheck: false, loginWall: false, accountCreation: false};
const CASES = [
  // chip/reason: the words the person reads for that read, written out here (not derived from the renderer's table, which would pass with the table wrong).
  {name: 'plain, every answer saved', judged: plain, allFactsSaved: true, chip: 'Can send itself', reason: 'Saved answers matched the fields seen in the last check'},
  {name: 'plain, an answer not saved', judged: plain, allFactsSaved: false, chip: 'Waits for your Submit', reason: 'answers you have not saved'},
  {name: 'bot check', judged: {...plain, botCheck: true}, chip: 'Waits for your Submit', reason: 'a check that you are human'},   // was the raw id 'captcha' (#3548 review)
  {name: 'login wall', judged: {...plain, loginWall: true}, chip: 'Waits for your Submit', reason: 'login wall'},
  {name: 'account to create', judged: {...plain, accountCreation: true}, chip: 'In your Chrome', reason: 'asks you to create an account'},
].map((item, index) => ({...item, url: `https://jobs.triage-chip.example/roles/${index + 1}`, read: readFromJudge(item.judged, {allFactsSaved: item.allFactsSaved})}));
const JOBS = CASES.map((item, index) => ({id: index + 1, code: `c${index + 1}`, title: `Chip Engineer ${index + 1}`, company: 'Triage chip fixtures', stage: null, location: 'Zurich', work_mode: 'Hybrid',
  url: item.url, posted_at: '2099-01-01', first_seen_at: '2099-01-01', status: 'unreviewed', fit: 90 - index, reason: 'A fictional match.', rank: 100 - index, skills: []}));
let screen, unread, closed;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({settings: {apply: {mode: 'fill'}, demoTriageReads: Object.fromEntries(CASES.map(item => [item.url, item.read]))}, files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 5, 'the five job rows');
    const chips = () => [...document.querySelectorAll('article.job-row')].map(row => {
      const value = row.querySelector('.role > .chip-tag .chip-value');
      return {url: row.dataset.url, label: value?.textContent.trim() || '', reason: value?.closest('.chip-tag')?.getAttribute('title') || ''};
    });
    const unread = chips();
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open, 'the popup');
    const field = document.getElementById('triage-n');
    field.value = '5'; field.dispatchEvent(new window.Event('input', {bubbles: true}));
    await kit.until(() => document.getElementById('triage-start').textContent.trim() === 'Check 5 jobs', 'the popup to offer Check 5 jobs');
    document.getElementById('triage-start').click();
    const finished = await kit.until(() => {
      const now = chips();
      return document.getElementById('triage-progress')?.hidden === true && document.querySelectorAll('#triage-results li').length === 5 && now.every(item => item.label) ? now : '';
    }, 'every row to show its chip and the dialog to list all 5 results');
    return {unread, finished};
  }});
});

// Gitar on #3556: the toast of a run with a read that could not be made (words and warn tone) was never asserted. The same five jobs, one read unreadable, through the real Start button.
before(() => {
  if (needsElectron.skip) return;
  const reads = Object.fromEntries(CASES.map((item, index) => [item.url, index === 4 ? {unreadable: true, why: 'timeout'} : index === 0 ? {...item.read, simple: true, why: '', questions: ['Start date']} : item.read]));
  const match = {[CASES[0].url]: {missing: [{kind: 'detail', label: 'Notice period'}], unjudged: 0}};   // L2b: the demo's one match says the first form lacks a detail
  unread = probeWindow({settings: {apply: {mode: 'fill'}, demoTriageReads: reads, demoTriageMatch: match}, files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 5, 'the five job rows');
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open, 'the popup');
    const field = document.getElementById('triage-n');
    field.value = '5'; field.dispatchEvent(new window.Event('input', {bubbles: true}));
    await kit.until(() => document.getElementById('triage-start').textContent.trim() === 'Check 5 jobs', 'the popup to offer Check 5 jobs');
    document.getElementById('triage-start').click();
    const toast = await kit.until(() => document.querySelector('#toasts .toast'), 'the pop-up that says how the check ended');
    await kit.until(() => document.getElementById('triage-progress')?.hidden === true && document.querySelectorAll('#triage-results li').length === 5, 'all five results');
    const row = [...document.querySelectorAll('article.job-row')].find(one => one.dataset.url === 'https://jobs.triage-chip.example/roles/5');
    const value = row.querySelector('.role > .chip-tag .chip-value');
    const first = [...document.querySelectorAll('article.job-row')].find(one => one.dataset.url === 'https://jobs.triage-chip.example/roles/1')?.querySelector('.role > .chip-tag .chip-value');
    return {toast: toast.textContent.replace(/\s+/g, ' ').trim(), warn: toast.classList.contains('tone-warn'), label: value?.textContent.trim(), reason: value?.closest('.chip-tag')?.getAttribute('title'), firstLabel: first?.textContent.trim(), firstReason: first?.closest('.chip-tag')?.getAttribute('title')};
  }});
});

// Coordinator, 13 Dec 2026: "0 of 3 checked" under two jobs that have their answer. The three best jobs: two postings that are gone and one read that could not be made.
before(() => {
  if (needsElectron.skip) return;
  const GONE = {unreadable: true, why: 'posting_gone'}, reads = {[CASES[0].url]: GONE, [CASES[1].url]: GONE, [CASES[2].url]: {unreadable: true, why: 'timeout'}};
  closed = probeWindow({settings: {apply: {mode: 'fill'}, demoTriageReads: reads}, files: {'jobs.json': {jobs: JOBS.slice(0, 3), total: 3, filtered: 3}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 3, 'the three job rows');
    const start = document.getElementById('triage-start');
    document.getElementById('triage-open').click();
    await kit.until(() => start.textContent.trim() === 'Check 3 jobs', 'the popup to offer the three');
    start.click();
    const toast = await kit.until(() => document.querySelector('#toasts .toast'), 'the pop-up that says how the check ended');
    return {toast: toast.textContent, open: document.getElementById('triage-dialog').open, line: document.getElementById('triage-count').textContent, next: start.textContent.trim(),
      rows: [...document.querySelectorAll('#triage-results li')].map(row => row.querySelector('small')?.textContent)};
  }});
});

test('a posting that is gone counts as checked, the dialog stays with what it found, and the button offers only what can still be checked', live, () => {
  const {toast, ...rest} = closed.result;
  assert.deepEqual(rest, {open: true, line: 'Finished · 2 of 3 checked', next: 'Check 1 job', rows: ['the job posting is no longer online', 'the job posting is no longer online', 'took too long']});
  assert.match(toast, /Checked 2 of 3, 1 couldn't be read/);
});

test('a check where one read could not be made says so in a warn pop-up, and that row says Couldn\'t read with its reason', live, () => {
  assert.match(unread.result.toast, /Checked 4 of 5, 1 couldn't be read/);
  assert.equal(unread.result.warn, true, 'the pop-up is the warn tone, not the plain one');
  assert.equal(unread.result.label, 'Couldn\'t read');
  assert.equal(unread.result.reason, 'took too long');
});

test('through the real Start the simple form whose required question lacks a saved detail says which (the demo\'s one match)', live, () => {
  assert.equal(unread.result.firstLabel, 'Waits for your Submit');
  assert.match(unread.result.firstReason, /needs your details: Notice period$/);
});

test('every combination of the reader\'s flags reaches a chip, and every chip is reachable by a verdict (the pure half of the old step)', () => {
  const flags = Object.keys(readFromJudge(plain));
  const reads = flags.reduce((rows, flag) => rows.flatMap(row => [true, false, null, undefined].map(value => ({...row, [flag]: value}))), [{}]);
  assert.deepEqual(new Set(reads.map(read => modeOfRead(read).mode)), new Set(Object.keys(CHIPS)), 'every chip mode needs a verdict and every verdict a chip mode');
  const distinct = new Set(CASES.map(item => JSON.stringify(modeOfRead(item.read))));
  assert.equal(distinct.size, CASES.length, 'each fixture must cover a different mode and reason');
  // The one verdict no page read reaches: triage-reader.report fixes eligible: true (apply-triage-mode.test.js covers an ineligible job).
  const saved = readFromJudge(plain, {allFactsSaved: true});
  const reachable = new Set(reads.map(read => JSON.stringify(modeOfRead(read))));
  assert.deepEqual([...reachable].filter(key => !distinct.has(key)), [JSON.stringify(modeOfRead({...saved, eligible: false}))], 'a verdict has no fixture');
});

test('before any Check no job has a tag; after one Check each row shows the chip and the reason of its own read', live, () => {
  assert.deepEqual(screen.result.unread.map(item => item.label), CASES.map(() => ''));
  for (const item of CASES) {
    const row = screen.result.finished.find(one => one.url === item.url);
    assert.equal(row.label, item.chip, `${item.name}: wrong chip`);
    assert.ok(row.reason.endsWith(item.reason), `${item.name}: wrong verdict reason: ${row.reason}`);
  }
  assert.equal(new Set(screen.result.finished.map(item => item.label)).size, 3, 'the five reads reach three chips (Can send itself, Waits for your Submit, In your Chrome); their sub-statuses differ');
});

test('a Check reads only: the app is asked for no apply, no kit and no reopen (the demo logs every blocked action)', live, () => {
  const called = screen.log.filter(line => line.includes('a blocked action was called'));
  assert.deepEqual(called, [], `a Check called ${called.join(' | ')}`);
});
