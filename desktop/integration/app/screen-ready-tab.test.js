/* global document, window */
// Applying → Ready to send in the app's demo window, layer 2: a finished check ends on Jobs; Ready to send holds saved, filled forms only, so no job the check only read is drawn there
// (owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)"); the jobs that need the person first stay under Needs you; opening an application goes back to the Applications tab.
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
    await kit.until(() => !document.getElementById('triage-dialog').open && document.querySelector('#ap-needs-sections .ss-row[data-key^="https://jobs.ready-tab.example/roles/"]'), 'the finished check to close its dialog');
    const landed = document.querySelector('.view[data-view=jobs]:not([hidden])') !== null;
    await kit.go('sessions');
    document.querySelector('[data-applying-tab="ready"]').click();
    await kit.until(() => !document.getElementById('ss-ready').hidden, 'Ready to send');
    const seen = {offered, landed, toast: document.getElementById('toasts').textContent, dialog: document.getElementById('triage-dialog').open, severe: kit.severe('sessions'),
      groups: Object.fromEntries([...document.querySelectorAll('.ready-group')].map(group => [group.dataset.group, [...group.querySelectorAll('.ss-row')].map(row => [row.querySelector('b').textContent, row.querySelector('button')?.textContent || ''])])),
      needs: [...document.querySelectorAll('#ap-needs-sections .ss-row[data-key^="https://jobs.ready-tab.example/roles/"]')].map(row => [row.querySelector('b').textContent, row.querySelector('.ss-row-do').textContent, row.closest('section').dataset.section]),
      words: document.getElementById('ss-ready').innerText};
    const {heardStored} = await import('./pages/jobs-triage.js');
    const question = 'Describe how you diagnosed a reliability problem. Explain the signals you used, how you tested your assumptions and what you learned from the incident. '
      + `Use the sample identifier ${'ExampleServiceIdentifier'.repeat(8)} in your example.`;
    heardStored({url: 'https://jobs.ready-tab.example/roles/2', read: {...later.read, match: {missing: [{kind: 'answer', label: question}], unjudged: 0, unnamed: 0}}});
    document.querySelector('[data-applying-tab="needs"]').click();   // the Needs-you-first jobs sit under the pipeline's Needs you tab (17 Dec 2026), hidden while Ready to send shows
    await kit.until(() => {
      const candidate = document.querySelector('#ap-needs-sections .ss-row[data-key$="/roles/2"]');
      return candidate?.querySelector('.ss-row-next')?.textContent.includes(question) && candidate;
    }, 'the long question on the row');
    const section = document.getElementById('ap-needs-sections');
    section.style.width = '500px';
    const bounds = section.getBoundingClientRect();
    // The list may be drawn again as it settles: the row there is now is the one hovered (its keyboard focus: needs-question-line.test.js).
    let label = null;
    const tip = await kit.until(() => {
      const now = document.querySelector('#ap-needs-sections .ss-row[data-key$="/roles/2"] .ss-row-next');
      if (now !== label) { label = now; label?.dispatchEvent(new window.MouseEvent('mouseover', {bubbles: true})); }
      return label?.isConnected && document.querySelector('.ui-tooltip:not([hidden])');
    }, 'the tooltip of the long question');
    const shown = tip.getBoundingClientRect(), line = label.getBoundingClientRect(), answer = label.closest('.ss-row'), button = answer.querySelector('.ss-row-do').getBoundingClientRect();
    seen.preview = {
      width: bounds.width, edge: bounds.right, button: button.right,
      oneLine: line.height < parseFloat(window.getComputedStyle(label).lineHeight || 24) * 1.5, fits: line.right <= button.left, noMore: ![...answer.querySelectorAll('button')].some(each => /^(more|show less)$/i.test(each.textContent.trim())),
      whole: tip.textContent.includes(question), bounded: shown.width <= 481 && shown.right <= window.innerWidth,
    };
    label.dispatchEvent(new window.MouseEvent('mouseout', {bubbles: true}));
    section.style.width = '';
    document.querySelector('[data-applying-tab="ready"]').click();   // back to Ready to send: a check that now finds nothing to do still lists nothing there
    heardStored({url: later.url, read: later.read});   // what the app sends when its own next try worked
    await new Promise(done => setTimeout(done, 300));
    seen.moved = !document.querySelector(`#ready-groups .ss-row[data-key="${later.url}"]`);
    await kit.go('sessions');
    const opened = await kit.until(() => !document.getElementById('ss-apps').hidden && document.getElementById('ss-ready').hidden, 'an application opened from the menu to show on Applications');
    document.dispatchEvent(new window.Event('open-ready-tab'));
    const again = await kit.until(() => !document.getElementById('ss-ready').hidden, 'the palette entry to show the tab');
    // A check the schedule stored while the tab is open, as main tells it (preload onReadinessStored -> pages/jobs-triage.js heardStored).
    const rowsNow = () => [...document.querySelectorAll('#ap-needs-sections .ss-row[data-key^="https://jobs.ready-tab.example/roles/"] b')].map(node => node.textContent);
    const before = rowsNow();
    heardStored({url: 'https://jobs.ready-tab.example/roles/4', read: {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, why: '', questions: ['Why us?'], match: {missing: [{kind: 'answer', label: 'Why us?'}], unjudged: 0, unnamed: 0}}});   // words-ok: our own read's fields
    const live = await kit.until(() => rowsNow().includes('Tab Engineer 4'), 'the stored check to show on the open tab');
    return {...seen, opened, again, before, live};
  }});
});

// Why-changed: a finished check landed on Ready to send with its "Can be applied automatically" group — owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)": Ready to send holds saved, filled forms only; the check ends on Jobs.
test('a finished check closes its dialog and ends on Jobs; Ready to send lists no job it only read; the jobs that need the person first stay under Needs you', live, () => {
  assert.deepEqual([screen.result.dialog, screen.result.landed], [false, true]);
  const mine = Object.fromEntries(Object.entries(screen.result.groups).map(([name, rows]) => [name, rows.filter(([title]) => title.startsWith('Tab Engineer'))]));
  assert.equal(mine.auto, undefined, 'no "Can be applied automatically" group');
  assert.equal(mine.waiting, undefined);
  assert.doesNotMatch(screen.result.words, /Tab Engineer/, 'Ready to send lists none of the checked jobs');
  // Why-changed: a job only checked, never started, offered Apply as a restart — owner, 22 Dec 2026, via coordinator 27, A117 "Own section": it waits under "Not started yet", and Apply starts it.
  assert.deepEqual(screen.result.needs.filter(([title]) => title.startsWith('Tab Engineer')), [['Tab Engineer 2', 'Answer', 'answer'], ['Tab Engineer 3', 'Apply', 'start']]);
  assert.doesNotMatch(screen.result.words, /Tab Engineer 4/, 'a form that could not be read is promised nowhere');
  assert.deepEqual(screen.result.severe, []);
});

// 13 Dec 2026, the live check of 10 real jobs: three were applied to already, and the AI was busy at the last step with nothing said.
test('a job already applied to is not offered, and a form the AI could not compare is said in the toast, never listed in Ready to send', live, () => {
  const {offered, groups, words, toast, moved} = screen.result;
  assert.equal(offered, 'Check 5 jobs');
  assert.doesNotMatch(words, /Tab Engineer 6/);
  assert.equal(groups.waiting, undefined, 'a form waiting for its comparison is not in Ready to send either');
  assert.doesNotMatch(words, /Tab Engineer 5/);
  assert.match(toast, /your saved answers are compared again soon/);
  assert.equal(moved, true, 'its comparison done, it still is not listed in Ready to send');
});

// Why-changed: the row no longer expands with More — the owner, 23 Dec 2026: "very texty/longy... breaks the UI look and feel".
test('a long question is one line before Answer in the narrow list, and its tooltip says it whole', live, () => {
  const {width, edge, button, oneLine, fits, noMore, whole, bounded} = screen.result.preview;
  assert.equal(width, 500);
  assert.ok(button <= edge, `the Answer button ends at ${button}, the list at ${edge}`);
  assert.deepEqual({oneLine, fits, noMore, whole, bounded}, {oneLine: true, fits: true, noMore: true, whole: true, bounded: true});
});

test('an application opened from the menu shows on Applications, and the palette entry comes back to the tab', live, () => {
  assert.deepEqual([screen.result.opened, screen.result.again], [true, true]);
});

test('the tab submits nothing: no Submit button on it, and the app was asked for no application', live, () => {
  assert.ok(!Object.values(screen.result.groups).flat().some(([, label]) => /^submit/i.test(label)));
  assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []);
});

// Why (13 Dec 2026, the end-to-end run; 18 Dec 2026, only forward): the report said 8 jobs and the tab showed 6, because nothing told the window about the checks the schedule stored; a stored check now shows where it lives, under Needs you (Ready to send holds saved forms only).
test('a check the schedule stores while Applying is open shows at once under Needs you, without a new list read', live, () => {
  assert.ok(!screen.result.before.includes('Tab Engineer 4'));
  assert.equal(screen.result.live, true);
});
