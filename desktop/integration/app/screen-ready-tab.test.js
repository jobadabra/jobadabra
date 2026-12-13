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
const READS = {[url(1)]: SIMPLE, [url(2)]: SIMPLE, [url(3)]: {...SIMPLE, simple: false, why: 'captcha', captcha: true}, [url(4)]: {unreadable: true, why: 'timeout'}};   // words-ok: our own read's fields
const MATCH = {[url(1)]: {missing: [], unjudged: 0, unnamed: 0}, [url(2)]: {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0, unnamed: 0}};
const JOBS = [1, 2, 3, 4].map(n => ({id: n, code: `t${n}`, title: `Tab Engineer ${n}`, company: 'Ready tab fixtures', stage: null, location: 'Zurich', work_mode: 'Hybrid', url: url(n), posted_at: '2099-01-01',
  first_seen_at: '2099-01-01', status: 'unreviewed', fit: 95 - n, reason: 'A fictional match.', rank: 100 - n, skills: []}));
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({settings: {demoTriageReads: READS, demoTriageMatch: MATCH}, files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 4, 'the job rows');
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open && !document.getElementById('triage-start').disabled, 'the check to be offered');
    document.getElementById('triage-start').click();
    await kit.until(() => document.querySelector('.view[data-view=sessions]:not([hidden]) #ss-ready:not([hidden]) .ready-group'), 'the finished check to land on Ready to send');
    const seen = {dialog: document.getElementById('triage-dialog').open, severe: kit.severe('sessions'),
      groups: Object.fromEntries([...document.querySelectorAll('.ready-group')].map(group => [group.dataset.group, [...group.querySelectorAll('.review-item')].map(row => [row.querySelector('b').textContent, row.querySelector('.review-actions button').textContent])])),
      words: document.getElementById('ss-ready').innerText};
    await kit.go('sessions');
    const opened = await kit.until(() => !document.getElementById('ss-apps').hidden && document.getElementById('ss-ready').hidden, 'an application opened from the menu to show on Applications');
    document.dispatchEvent(new window.Event('open-ready-tab'));
    const again = await kit.until(() => !document.getElementById('ss-ready').hidden, 'the palette entry to show the tab');
    // A check the schedule stored while the tab is open, as main tells it (preload onReadinessStored -> pages/jobs-triage.js heardStored).
    const {heardStored} = await import('./pages/jobs-triage.js'), rowsNow = () => [...document.querySelectorAll('.ready-group[data-group=auto] .review-item b')].map(node => node.textContent);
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
