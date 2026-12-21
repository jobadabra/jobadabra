/* global document, window */
// Applying's list and drawer in the app's demo window (coordinator 27's QA, 19 Dec 2026; plan docs/superpowers/plans/2026-12-19-max-automation.md 3/3): an application that may already be
// sent comes first on Needs you, one press switches rows while the drawer is open, "Cancel all applications" is in the ⋯ of the whole list, the dock and the sidebar say one number,
// and a long question in Fill your details never pushes the Next arrow out of the drawer.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
const session = (id, company, background) => ({id, kind: 'form', url: `https://jobs.applying-fixes.example/${id}`, title: 'Platform Engineer', company, location: '', workMode: '', stage: '', stuck: '', inChrome: false,
  claudeId: '', asked: false, transcript: '', events: [], outcome: '', status: 'running', note: '', question: '', answered: false, startedAt: NOW, endedAt: null, exitCode: null, needsYouSince: NOW,
  background: {mode: 'fill', reason: '', readyAt: 0, dueAt: 0, manualOverride: false, ...background}});
const SESSIONS = [session('a', 'Alpha Co', {state: 'needs_user_handoff', reason: 'stopped'}), session('b', 'Beta Co', {state: 'needs_user_handoff', reason: 'stopped'}),
  session('u', 'Unsure Co', {state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}), session('r', 'Ready Co', {state: 'ready_for_review', readyAt: 1, readyToSendAt: 1})];
const LONG = 'Do you consent to Example Corp retaining your data for consideration for future employment opportunities for up to 720 days?';
const detail = (key, question) => ({key, question, hint: '', format: {kind: 'text', options: [], list: ''}, details: {kind: 'missing', where: 'Work eligibility', fact: question}});
let list, drawer;

before(() => {
  if (needsElectron.skip) return;
  list = probeWindow({files: {'sessions.json': SESSIONS}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    const dock = await kit.until(() => { const pills = [...document.querySelectorAll('#sd-summary .ui-pill')].map(pill => pill.textContent.trim()); return pills.some(text => /need/.test(text)) ? pills : null; }, 'the dock to count the sessions');
    const foot = document.getElementById('nav-sessions-text').textContent.trim();
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=needs]').click();
    const rows = () => [...document.querySelectorAll('#ap-needs-sections .ss-row:not([data-step=ConfirmSent])')], verify = () => document.querySelector('#ap-needs-sections .ss-row[data-step=ConfirmSent]'), title = () => document.getElementById('ss-title').textContent;
    const open = () => !document.getElementById('ss-drawer-layer').hidden, marked = () => rows().filter(row => row.classList.contains('is-current')).length;
    await kit.until(() => rows().length === 2 && verify(), 'the two rows and the one to verify');
    const unsureFirst = verify().closest('section').dataset.section === 'restart' && !verify().previousElementSibling;
    const press = node => { const box = node.getBoundingClientRect(), at = {clientX: box.left + 60, clientY: box.top + 12}; document.elementFromPoint(at.clientX, at.clientY).dispatchEvent(new window.MouseEvent('click', {bubbles: true, ...at})); };
    const named = rows().map(row => /Alpha Co|Beta Co/.exec(row.textContent)[0]);
    press(rows()[0]);
    await kit.until(() => open() && title() === named[0], 'the first row in the drawer');
    press(rows()[1]);   // lands on the backdrop, over the second row
    const switched = await kit.until(() => title() === named[1] && marked() === 1 && {open: open()}, 'one press to show the second row');
    document.querySelector('#ss-list-more button').click();
    const menu = await kit.until(() => { const items = [...document.querySelectorAll('.ui-menu [role=menuitem]')].map(item => item.textContent.trim()); return items.length ? items : null; }, 'the ⋯ menu');
    document.querySelector('#ss-list-more button').click();
    press(rows()[1]);   // the row already shown
    await kit.until(() => !open(), 'a press on the row shown to close the drawer');
    return {dock, foot, unsureFirst, switched, menu, left: marked()};
  }}).result;
});

before(() => {
  if (needsElectron.skip) return;
  drawer = probeWindow({picture: 'fill-details-long', settings: {demoDetailsReview: [detail('details:missing:{"id":"a"}', LONG), detail('details:missing:{"id":"b"}', 'Notice period')]}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    const {openQuestionReview} = await import('./pages/question-review.js');
    await openQuestionReview({queue: 'details', force: true});
    const next = await kit.until(() => [...document.querySelectorAll('#review-drawer-layer .qr-arrow')].pop(), 'the Next arrow');
    return {next: Math.round(next.getBoundingClientRect().right), answer: Math.round(document.querySelector('.qr-answer').getBoundingClientRect().right), title: document.querySelector('.qr-nav-title').textContent};
  }}).result;
});

// Why-changed: it was the first section of Needs you — owner, 20 Dec 2026, on the render (three sections, the easiest first): it is the first row of Check or restart.
test('an application that may already be sent comes first in Check or restart', live, () => assert.equal(list.unsureFirst, true));

test('with the drawer open, one press on another row shows that row; a press on the row shown closes the drawer', live, () => {
  assert.deepEqual(list.switched, {open: true});
  assert.equal(list.left, 0, 'no row stays marked once the drawer is closed');
});

// Owner, 21 Dec 2026, "B: only this job's actions (Recommended)": what acts on every application left the menu of one (screen-row-menu.test.js holds that menu).
test('the menu at the top of the list ends with "Cancel all applications"', live, () => {
  assert.equal(list.menu.at(-1), 'Cancel all applications', list.menu.join(' | '));
});

test('the dock says the sidebar\'s number, and a filled form that only waits for Submit is ready to send', live, () => {
  assert.ok(list.dock.includes(list.foot), `the dock says ${list.dock.join(', ')}, the sidebar says ${list.foot}`);
  assert.ok(list.dock.includes('1 ready to send'), list.dock.join(', '));
});

test('a long question keeps the Next arrow inside the drawer, in line with the answer box', live, () => {
  assert.match(drawer.title, /^Do you consent to Example Corp retaining your data/);
  assert.ok(drawer.next <= drawer.answer, `the arrow ends at ${drawer.next} px, the answer box under it at ${drawer.answer} px`);
});
