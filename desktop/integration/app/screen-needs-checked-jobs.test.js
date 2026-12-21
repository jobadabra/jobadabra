/* global document, window, KeyboardEvent */
// Guard: release — a checked job on Needs you asks only what the app can answer, closing its questions leaves the person there, and a cancelled job is in no count (A61 and A66, both seen live 21 Dec 2026).
// Layer 2: the app's demo window on fictional jobs with real stored checks (lib/apply-readiness.js pack). No press here submits.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {pack, rowCheck} from '../../lib/apply-readiness.js';
import {gatherParts} from '../../lib/daily-wire.js';
import {tallyOf} from '../../lib/scheduled-report.js';
import {missingOf} from '../../lib/triage-match.js';
import {keyOf} from '../../renderer/question-filter.js';
import {readyGroups} from '../../renderer/ready-groups.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOTICE = 'What is your notice period?', CONSENT = 'Data Consent';
const JUDGED = {[keyOf(NOTICE)]: {reuse: 'reusable', covered_by: ''}, [keyOf(CONSENT)]: {reuse: 'consent', covered_by: ''}};
const checkOf = labels => pack({eligible: true, captcha: false, login: false, accountCreation: false, simple: true, why: '', questions: labels, match: missingOf(labels, JUDGED, [], () => '', new Set(), labels.map((_, at) => at))});   // words-ok: our own read's fields
const JOBS = [['mixed', 'Granite Pay', [CONSENT, NOTICE]], ['consent', 'Ember Systems', [CONSENT]], ['cancelled', 'Boreal Labs', [NOTICE], true], ['cancelled-ready', 'Iris Cloud', [], true]].map(([id, company, labels, cancelled], at) => ({
  id: at + 1, code: `n${at}`, title: 'Platform Engineer', company, stage: 'Kit ready', location: 'Zurich', work_mode: 'Hybrid', url: `https://jobs.needs-checked.example/${id}`, posted_at: '', first_seen_at: '2099-01-01', status: 'saved',
  fit: 90 - at, reason: 'A fictional match.', rank: 90 - at, skills: [], apply_readiness: checkOf(labels), ...(cancelled ? {cancelled: true} : {})}));
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({picture: 'needs-you-checked', files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}, 'sessions.json': []}, settings: {openQuestions: [{key: 'q-notice', question: 'What is your notice period?', company: 'Granite Pay'}]}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    const listed = await kit.until(() => { const rows = document.querySelectorAll('article.job-row').length; return rows >= 4 && rows; }, 'the four job rows');
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=needs]').click();
    const rows = () => [...document.querySelectorAll('#ap-needs-sections .ss-row')];
    await kit.until(() => rows().length >= 2, 'the checked jobs that need the person');
    const number = id => Number(/\d+/.exec(document.getElementById(id)?.textContent || '')?.[0] || 0);
    const said = rows().map(row => [row.querySelector('.ss-row-top').textContent.split(' · ')[0], row.querySelector('.ss-row-next').textContent, row.querySelector('.ss-row-do').textContent]);
    const counts = {rows: rows().length, tab: number('pl-needs-count'), menu: number('nav-applying-badge'), ready: number('ss-ready-count')};
    rows().find(row => row.textContent.includes('Granite Pay')).querySelector('.ss-row-do').click();
    await kit.until(() => !document.getElementById('review-drawer-layer').hidden && document.getElementById('review-drawer-layer').textContent.includes('What is your notice period?'), 'the question of that job');
    const names = document.getElementById('review-drawer-layer').textContent.includes('Data Consent');
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    await kit.until(() => document.getElementById('review-drawer-layer').hidden, 'the questions closed');
    await kit.until(() => rows().length === 2, 'the rows still there');
    const after = {needs: !document.querySelector('.view[data-view="sessions"]').hidden, panel: !document.getElementById('job-drawer-layer').hidden};
    // One job leaves Needs you with no other change (a cancel's mark): the sidebar's number is read the moment the tab's changes, then all is put back.
    const leaves = async (cancelled, want) => {
      window.__jp.shared.allJobs.find(job => job.company === 'Ember Systems').cancelled = cancelled;
      document.dispatchEvent(new Event('readiness-changed'));
      await kit.until(() => number('pl-needs-count') === want, `the tab to say ${want}`);
      return {rows: rows().length, tab: number('pl-needs-count'), menu: number('nav-applying-badge')};
    };
    const moved = [await leaves(true, 1), await leaves(false, 2)];
    return {listed, moved, said, counts, names, after, severe: kit.severe('sessions')};
  }});
});

test('the row names and counts only what the app can take; with only a consent left it opens the form', live, () => {
  assert.deepEqual(screen.result.said.sort(), [['Ember Systems', 'Open the form to see what it asks', 'Open form'], ['Granite Pay', '1 question: “What is your notice period?”', 'Answer']]);
  assert.equal(screen.result.names, false, 'the questions it opens do not name the consent either');
  assert.deepEqual(screen.result.severe, []);
});

// Why (A66, seen live 21 Dec 2026): the counter beside Applying stayed at 30 after several cancels; it was drawn before the jobs were counted again.
test('when a job leaves Needs you, or comes back, the sidebar says the new number at once', live, () => assert.deepEqual(screen.result.moved, [{rows: 1, tab: 1, menu: 1}, {rows: 2, tab: 2, menu: 2}]));

test('closing the questions leaves the person on Needs you, no job panel over it', live, () => assert.deepEqual(screen.result.after, {needs: true, panel: false}));

test('the rows, the tab, the sidebar, the daily message and the scheduled report say one number, without the cancelled jobs; Jobs still lists them', live, async () => {
  const {listed, counts} = screen.result, groups = readyGroups(JOBS, [], url => rowCheck(JOBS.find(job => job.url === url)));
  const storage = {settings: () => ({}), secret: () => ''}, parts = await gatherParts(storage, {since: Date.now(), sent: [], few: null}, {jobs: async () => ({jobs: JOBS}), sessions: {list: () => []}, tracking: () => false});
  const daily = parts.filter(part => ['questions', 'needs', 'forms'].includes(part.id));
  assert.deepEqual(daily.map(part => [part.id, part.lines]), [['questions', [NOTICE]], ['needs', ['Platform Engineer · Ember Systems']]], 'the message names no consent either');
  const report = tallyOf(['apply', 'ready'], groups);
  assert.deepEqual({...counts, daily: daily.reduce((sum, part) => sum + part.n, 0), report: report.needs, auto: report.auto, listed}, {rows: 2, tab: 2, menu: 2, ready: 0, daily: 2, report: 2, auto: 0, listed: 4});
});
