/* global document */
// Guard: release — Needs you names one next step per application (owner, 20 Dec 2026, on the renders: three sections, the easiest first, "B, every button orange"; via coordinator 27: "very clear
// at any point"). Layer 2: the app's demo window with one application per step, all fictional. Safety: no press here submits; the demo refuses every blocked action.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString(), HANDED = 'needs_user_handoff';
const CASES = [['sign', 'Boreal Labs', {reason: 'sign_in_required'}], ['three', 'Granite Pay', {reason: 'incomplete_or_uncertain', missing: ['Expected salary', 'Notice period', 'Do you need a visa?']}],
  ['one', 'Ember Systems', {reason: 'app_closed', missing: ['What is your notice period?']}], ['gone', 'Kestrel Data', {reason: 'posting_gone'}], ['empty', 'Juniper Works', {reason: 'stopped', stopSource: 'user', kept: false}],
  ['kept', 'Iris Cloud', {reason: 'stopped', stopSource: 'user', kept: true}], ['check', 'Aurora Grid', {state: 'manual_submit_required', reason: 'captcha_runtime'}], ['unsure', 'Harbor Mobility', {reason: 'submission_outcome_unknown'}]];   // words-ok: our own hand-off reason ids
const SESSIONS = CASES.map(([id, company, background]) => ({id, kind: 'form', url: `https://jobs.needs-rows.example/${id}`, title: 'Platform Engineer', company, status: 'input', stuck: '', events: [], note: '', question: '', startedAt: NOW, endedAt: null,
  background: {mode: 'fill', state: HANDED, readyAt: 0, dueAt: 0, manualOverride: true, ...background}}));
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({picture: 'needs-you-rows', files: {'sessions.json': SESSIONS}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=needs]').click();
    const rows = () => [...document.querySelectorAll('#ap-needs-sections .ss-row')];
    await kit.until(() => rows().length >= 8, 'the eight rows');
    const number = node => Number(/\d+/.exec(node?.textContent || '')?.[0] || 0);
    const sections = [...document.querySelectorAll('#ap-needs-sections > section')].map(section => ({title: section.querySelector('h2').textContent, rows: [...section.querySelectorAll('.ss-row')].map(row => ({
      company: row.querySelector('.ss-row-top').textContent.split(' · ')[0], line: row.querySelector('.step-mark .chip-value')?.textContent || '', tip: (row.querySelector('.step-mark') || row.querySelector('.ss-row-do')).dataset.tipWhole, buttons: [...row.querySelectorAll('button:not(.ss-row-more)')].map(button => button.textContent || button.ariaLabel), solid: row.querySelector('.ss-row-do').classList.contains('primary'), orange: row.querySelector('.ss-row-do').classList.contains('is-signal')}))}));
    const counts = {rows: rows().length, tab: number(document.getElementById('pl-needs-count')), menu: number(document.getElementById('nav-applying-badge')), foot: number(document.getElementById('nav-sessions-text'))};
    const ends = rows().map(row => Math.round(row.querySelector('.ss-row-do').getBoundingClientRect().right)), tags = document.querySelectorAll('#ap-needs-sections .mode-pill').length;
    const pressOf = id => document.querySelector(`#ap-needs-sections .ss-row[data-key="${id}"] .ss-row-do`);
    pressOf('one').click();
    const opened = await kit.until(() => { const box = document.querySelector('#ss-drawer .ss-ask-input'); return box?.getClientRects().length && document.querySelector('.ss-row.is-current') ? {question: box.getAttribute('aria-label'), marked: document.querySelector('.ss-row.is-current')?.dataset.key} : null; }, 'the question in the drawer');
    document.getElementById('ss-drawer-close').click();
    pressOf('unsure').click();
    const asked = await kit.until(() => document.getElementById('ss-sent-day') && document.getElementById('ss-next-title').textContent.trim(), 'the question whether it was sent');
    return {sections, counts, ends, tags, opened, asked, width: document.documentElement.clientWidth, severe: kit.severe('sessions')};
  }});
});

test('three sections, the easiest first; each row says its one step and has one orange button named after it', live, () => {
  const [one, answer, restart] = screen.result.sections;
  assert.deepEqual([one.title, answer.title, restart.title], ['2 jobs need just one step from you', 'Answer questions', 'Check or restart']);
  const said = section => section.rows.map(({company, line, buttons}) => [company, line, ...buttons]);
  // Why-changed: each row had a sentence — owner, 23 Dec 2026, on the picture of the new rows: "yes": a mark of two or three words, or none; the sentence is its tooltip, or the button's.
  assert.deepEqual(said(one).sort(), [['Aurora Grid', 'Robot check', 'Solve the check'], ['Boreal Labs', 'Sign-in needed', 'Sign in']]);
  assert.deepEqual(said(answer), [['Ember Systems', '1 question', 'Answer'], ['Granite Pay', '3 questions', 'Answer']], 'fewest questions first');
  assert.deepEqual(said(restart)[0], ['Harbor Mobility', 'Was it sent?', 'Check submission'], 'what may already be sent comes first');
  assert.deepEqual(said(restart).slice(1).sort(), [['Iris Cloud', '', 'Continue'],
    ['Juniper Works', '', 'Continue'], ['Kestrel Data', 'Job closed', 'Something wrong?', 'Remove']]);   // an application that ended badly also offers its report
  assert.ok(screen.result.sections.flatMap(section => section.rows).every(row => row.orange && !row.solid), 'equal rows: the main button is outlined in orange, never filled (owner, 23 Dec 2026)');
  const tips = Object.fromEntries(screen.result.sections.flatMap(section => section.rows).map(row => [row.company, row.tip]));
  assert.equal(tips['Granite Pay'], '3 questions, first: “Expected salary”');
  assert.equal(tips['Iris Cloud'], 'You stopped it. Your answers are kept and go back into the form.');
  assert.equal(tips['Juniper Works'], 'You stopped it. Goes on with your saved answers and CV.');
  assert.equal(screen.result.tags, 0, 'no mode tag beside the step');
});

// Why (promised on #4975): the tab once said 6 over 4 rows, so each number of the screen is compared with the rows themselves.
test('the tab, the menu and the foot count exactly the rows shown', live, () => {
  const {rows, tab, menu, foot} = screen.result.counts;
  assert.deepEqual({tab, menu, foot}, {tab: rows, menu: rows, foot: rows});
});

test('a press lands on its step: Answer opens the drawer on the question, Verify outcome asks whether it was sent', live, () => {
  assert.deepEqual(screen.result.opened, {question: 'What is your notice period?', marked: 'one'});
  assert.equal(screen.result.asked, 'Was this sent?');
  assert.deepEqual(screen.result.severe, []);
});

test('the buttons end in one column, inside the window', live, () => {
  assert.equal(new Set(screen.result.ends).size, 1, screen.result.ends.join(' '));
  assert.ok(screen.result.ends[0] < screen.result.width);
});

test('the app was asked to submit nothing', live, () => assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []));
