/* global document, window */
// Applying → Ready to send in the app's demo window, layer 2: a finished check lands on the tab, each job stands in the group its own check says, and opening an application goes back to the Applications tab.
// Safety: the tab has no Submit of its own, and showing it asks the app for nothing (the demo logs every blocked action).
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const SIMPLE = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: '', questions: ['Phone']};   // words-ok: our own read's fields
const url = n => `https://jobs.ready-tab.example/roles/${n}`;
const READS = {[url(1)]: SIMPLE, [url(2)]: SIMPLE, [url(3)]: {...SIMPLE, simple: false, why: 'captcha', captcha: true}, [url(4)]: {unreadable: true, why: 'timeout'}, [url(5)]: SIMPLE, [url(6)]: SIMPLE};   // words-ok: our own read's fields
const MATCH = {[url(1)]: {missing: [], unjudged: 0, unnamed: 0}, [url(2)]: {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0, unnamed: 0}, [url(5)]: {missing: [], unjudged: 1, unnamed: 0}};   // 5: the AI was busy at the match
const JOBS = [1, 2, 3, 4, 5, 6].map(n => ({id: n, code: `t${n}`, title: `Tab Engineer ${n}`, company: 'Ready tab fixtures', stage: null, location: 'Zurich', work_mode: 'Hybrid', url: url(n), posted_at: '2099-01-01',
  first_seen_at: '2099-01-01', status: 'unreviewed', fit: 95 - n, reason: 'A fictional match.', rank: 100 - n, skills: []})).map(job => (job.id === 6 ? {...job, status: 'applied', stage: 'Confirmation received'} : job));   // 6: already applied to
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({settings: {demoTriageReads: READS, demoTriageMatch: MATCH}, files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    const later = {url: 'https://jobs.ready-tab.example/roles/5', read: {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: '', questions: ['Phone'], match: {missing: [], unjudged: 0, unnamed: 0}}};   // words-ok: our own read's fields
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 4, 'the job rows');
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open && !document.getElementById('triage-start').disabled, 'the check to be offered');
    const offered = document.getElementById('triage-start').textContent.trim();
    document.getElementById('triage-start').click();
    await kit.until(() => document.querySelector('.view[data-view=sessions]:not([hidden]) #ss-ready:not([hidden]) .ready-group'), 'the finished check to land on Ready to send');
    const seen = {offered, toast: document.getElementById('toasts').textContent, dialog: document.getElementById('triage-dialog').open, severe: kit.severe('sessions'),
      groups: Object.fromEntries([...document.querySelectorAll('.ready-group')].map(group => [group.dataset.group, [...group.querySelectorAll('.review-item')].map(row => [row.querySelector('b').textContent, row.querySelector('.review-actions button')?.textContent || ''])])),
      words: document.getElementById('ss-ready').innerText};
    const {heardStored} = await import('./pages/jobs-triage.js');
    const LONG = ['What was your degree result, or the result you expect if you have not graduated?', 'How did you perform in mathematics at high school?', 'Please share your rationale or evidence for the performance you selected above'];
    heardStored({url: 'https://jobs.ready-tab.example/roles/2', read: {...later.read, match: {missing: LONG.map(label => ({kind: 'answer', label})), unjudged: 0, unnamed: 0}}});   // real questions are long
    document.querySelector('[data-applying-tab="needs"]').click();   // the Needs-you-first jobs sit under the pipeline's Needs you tab (17 Dec 2026), hidden while Ready to send shows
    seen.wide = await kit.until(() => { const row = document.querySelector('.ready-group[data-group=needs] .review-item[data-key$="/roles/2"]'), label = row?.querySelector('.ui-pill');
      return label?.title.includes('rationale') && {window: document.documentElement.clientWidth, cards: Math.max(...[...document.querySelectorAll('.ready-group')].map(card => card.getBoundingClientRect().right)), button: row.querySelector('.review-actions button').getBoundingClientRect().right, cut: label.scrollWidth > label.clientWidth}; }, 'the long questions on the row');
    document.querySelector('[data-applying-tab="ready"]').click();   // back to Ready to send, where the waiting form moves up
    heardStored({url: later.url, read: later.read});   // what the app sends when its own next try worked
    seen.moved = await kit.until(() => document.querySelector(`.ready-group[data-group=auto] .review-item[data-key="${later.url}"]`) && !document.querySelector('.ready-group[data-group=waiting]'), 'the waiting form to move up alone');
    await kit.go('sessions');
    const opened = await kit.until(() => !document.getElementById('ss-apps').hidden && document.getElementById('ss-ready').hidden, 'an application opened from the menu to show on Applications');
    document.dispatchEvent(new window.Event('open-ready-tab'));
    const again = await kit.until(() => !document.getElementById('ss-ready').hidden, 'the palette entry to show the tab');
    // A check the schedule stored while the tab is open, as main tells it (preload onReadinessStored -> pages/jobs-triage.js heardStored).
    const rowsNow = () => [...document.querySelectorAll('.ready-group[data-group=auto] .review-item b')].map(node => node.textContent);
    const before = rowsNow();
    heardStored({url: 'https://jobs.ready-tab.example/roles/4', read: {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, why: '', questions: [], match: {missing: [], unjudged: 0, unnamed: 0}}});   // words-ok: our own read's fields
    const live = await kit.until(() => rowsNow().includes('Tab Engineer 4'), 'the stored check to show on the open tab');
    return {...seen, opened, again, before, live};
  }});
});

test('a finished check closes its dialog and lands on Ready to send, each job in the group of its own check', live, () => {
  assert.equal(screen.result.dialog, false);
  const mine = Object.fromEntries(Object.entries(screen.result.groups).map(([name, rows]) => [name, rows.filter(([title]) => title.startsWith('Tab Engineer'))]));
  assert.deepEqual(mine.auto, [['Tab Engineer 1', 'Apply']]);
  assert.deepEqual(mine.needs, [['Tab Engineer 2', 'Answer'], ['Tab Engineer 3', 'Open form']]);
  assert.doesNotMatch(screen.result.words, /Tab Engineer 4/, 'a form that could not be read is promised nowhere');
  assert.deepEqual(screen.result.severe, []);
});

// 13 Dec 2026, the live check of 10 real jobs: three were applied to already, and the AI was busy at the last step with nothing said.
test('a job already applied to is not offered, and a form the AI could not compare waits by itself, is said, and moves up alone', live, () => {
  const {offered, groups, words, toast, moved} = screen.result;
  assert.equal(offered, 'Check 5 jobs');
  assert.doesNotMatch(words, /Tab Engineer 6/);
  assert.deepEqual(groups.waiting, [['Tab Engineer 5', '']], 'nothing to press');
  assert.match(words, /Answers still to compare[\s\S]*Nothing to do: we check your answers again soon/);
  assert.match(toast, /your saved answers are compared again soon/);
  assert.equal(moved, true);
});

test('long questions of a form stay inside the window: the label is cut, its whole text is on hover, the button is in view', live, () => {
  const {window: width, cards, button, cut} = screen.result.wide;
  assert.ok(cards <= width && button <= width, `cards end at ${cards}, the button at ${button}, the window at ${width}`);
  assert.equal(cut, true);
});

test('an application opened from the menu shows on Applications, and the palette entry comes back to the tab', live, () => {
  assert.deepEqual([screen.result.opened, screen.result.again], [true, true]);
});

test('the tab submits nothing: no Submit button on it, and the app was asked for no application', live, () => {
  assert.ok(!Object.values(screen.result.groups).flat().some(([, label]) => /^submit/i.test(label)));
  assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []);
});

// Why (13 Dec 2026, the end-to-end run): the report said 8 jobs and the tab showed 6, because nothing told the window about the checks the schedule stored.
test('a check the schedule stores while the tab is open shows at once, without a new list read', live, () => {
  assert.ok(!screen.result.before.includes('Tab Engineer 4'));
  assert.equal(screen.result.live, true);
});
