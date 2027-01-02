/* global document, window */
// Guard: release — one application says one thing: its row in Jobs and its row in Applying have the same line and the same button (A55, seen live by the owner's coordinator, 21 Dec 2026: Jobs said
// "Waits for your Submit · 3 answers needed" while Applying said "Nothing was kept, so it starts from an empty form"). Layer 2: the app's demo window, the same sessions on both screens, all fictional.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import * as terminals from '../../lib/terminals.js';
import {VERSION} from '../../renderer/row-check.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const HANDED = 'needs_user_handoff', url = id => `https://jobs.one-state.example/${id}`;
const CASES = [['empty', 'Juniper Works', {reason: 'stopped', kept: false}], ['kept', 'Iris Cloud', {reason: 'stopped', kept: true}], ['check', 'Aurora Grid', {state: 'manual_submit_required', reason: 'captcha_runtime'}],
  ['sign', 'Boreal Labs', {reason: 'sign_in_required'}], ['three', 'Granite Pay', {reason: 'incomplete_or_uncertain', missing: ['Expected salary', 'Notice period', 'Do you need a visa?']}],
  ['unsure', 'Harbor Mobility', {reason: 'submission_outcome_unknown'}], ['ready', 'Maple Freight', {state: 'ready_for_review', readyAt: 1, manualOverride: false}], ['applying', 'Lumen Post', {reason: 'no_form'}],
  ['fell', 'Willow Rail', {reason: 'incomplete_or_uncertain', readyAt: 1, readyToSendAt: 1, missing: ['Do you have the right to work here?']}]];   // words-ok: our own hand-off reason ids
// Why (#4881 passed on hand-made sessions with no `live`): these are made and listed by the app's own list (lib/terminals.js), so they carry exactly the fields the window gets.
const SESSIONS = CASES.map(([id, company, background]) => {
  terminals.startForm({id, url: url(id), title: 'Platform Engineer', company});
  terminals.record(id).background = {mode: 'fill', state: HANDED, reason: '', readyAt: 0, dueAt: 0, manualOverride: true, ...background};
  return terminals.get(id);
});
// The check made before each application: three questions with no saved answer. "plain" was checked and never started; "lost" is at Applying with no session.
const CHECK = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: false, simple: true, why: '', questions: ['A', 'B', 'C'].map(label => ({label, required: true})), match: {missing: ['A', 'B', 'C'].map(label => ({kind: 'question', label}))}};
const JOBS = [...CASES, ['plain', 'Nova Retail'], ['lost', 'Pine Media']].map(([id, company], index) => ({id: index + 1, code: `o${index + 1}`, title: 'Platform Engineer', company, stage: ['applying', 'lost'].includes(id) ? 'Applying' : 'Saved', location: 'Zurich', work_mode: 'Hybrid',
  url: url(id), posted_at: '2099-01-01', first_seen_at: '2099-01-01', status: ['applying', 'lost'].includes(id) ? 'applied' : 'saved', fit: 95 - index, reason: 'A fictional match.', rank: 100 - index, skills: [], kit: true, apply_readiness: JSON.stringify({v: VERSION, at: '2099-01-01T00:00:00Z', posted: '2099-01-01', read: CHECK}), check: {...CHECK, stored: true}}));
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({picture: 'one-state-jobs', files: {'sessions.json': SESSIONS, 'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    const applying = {}, tabs = {}, words = row => ({line: row.querySelector('.step-mark .chip-value')?.textContent || '', button: row.querySelector('.ss-row-do')?.textContent || ''});
    for (const [tab, box] of [['needs', '#ap-needs-sections'], ['ready', '#ap-ready, [data-group=submit]']]) {
      document.querySelector(`[data-applying-tab=${tab}]`)?.click();
      await kit.until(() => document.querySelector(tab === 'needs' ? '#ap-needs-sections .ss-row' : '[data-group=submit] .ss-row'), `the rows of ${tab} (${box})`);
      for (const row of document.querySelectorAll('.ss-row[data-key]')) if (row.getClientRects().length) { applying[row.dataset.key] = words(row); tabs[row.dataset.key] = tab; }
    }
    await kit.go('jobs');
    const rows = () => [...document.querySelectorAll('.job-row')];
    await kit.until(() => rows().length >= 1, 'the jobs');
    document.querySelector('[data-view-id=all], [data-jobs-view=all]')?.click();
    const jobs = {};
    for (const row of rows()) jobs[row.dataset.url.split('/').pop()] = {line: row.querySelector('.role > .chip-tag .chip-value')?.textContent.trim() || '', button: row.querySelector('.row-main')?.textContent.trim() || ''};
    document.querySelector('[data-mode=board]').click();
    await kit.until(() => document.querySelector('.board-card'), 'the board');
    const board = Object.fromEntries([...document.querySelectorAll('.board-card')].map(card => [card.dataset.url.split('/').pop(), card.querySelector('.chip-row > .step-mark .chip-value')?.textContent.trim() || '']));
    return {applying, tabs, jobs, board, listed: (window.__jp.shared.allJobs || []).length, severe: kit.severe('jobs')};
  }});
});

test('Jobs, its board and Applying say the same line, and the list has the same button, for every application', live, () => {
  const {applying, jobs, board} = screen.result;
  for (const [id] of CASES) {
    assert.ok(applying[id] && jobs[id], `${id} is on both screens`);
    assert.deepEqual({line: jobs[id].line, button: jobs[id].button}, applying[id], id);
    assert.equal(board[id], applying[id].line, `${id} on the board`);
  }
});

// Why (A69, seen live 21 Dec 2026): a form that stood ready came back from a restart with a required Yes/No open and kept its Ready to send row, asking for "Answer"; it belongs in Needs you, with its questions counted. Owner, the same day:
// "IN ready to send should be only the button "Send"... No further action from the user."
// Why-changed: its row named the question — owner, 23 Dec 2026, on the picture of the new rows: "yes": it counts them, and the tooltip names the first.
test('a form that was ready and has a required question open is in Needs you, counting it; Ready to send holds only what is ready', live, () => {
  const {applying, tabs} = screen.result;
  assert.deepEqual([tabs.fell, applying.fell], ['needs', {line: '1 question', button: 'Answer'}]);
  assert.deepEqual(Object.keys(tabs).filter(id => tabs[id] === 'ready'), ['ready']);
});

// Why (A56, seen live 21 Dec 2026): a job at Applying whose run never reached a form asked "Was it sent?" beside its own open application. Only a job with none asks it (owner, 18 Dec 2026).
test('"Was it sent?" is asked only of a job at Applying with no application open', live, () => {
  const {jobs} = screen.result;
  assert.deepEqual(Object.keys(jobs).filter(id => jobs[id].button === 'Was it sent?'), ['lost']);
});

test('a job that was only checked keeps its check and its own Apply button', live, () => {
  const {plain} = screen.result.jobs;
  assert.match(plain.line, /^In your Chrome/);
  assert.equal(plain.button, 'Apply in Chrome', 'the line and the button name the same place');
  assert.deepEqual(screen.result.severe, []);
});
