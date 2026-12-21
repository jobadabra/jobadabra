/* global document, performance, window */
// Guard: release — a state that cannot be is reported by itself (A69, seen live by the owner, 21 Dec 2026: Ready to send with a question open; "even one failure should show as broken"). Layer 2: the app's demo
// window with one planted row beside healthy ones, all fictional. The demo sends nothing: the report is read from the app's own log line, which holds exactly the fields that would leave (lib/problem-report.js).
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import * as terminals from '../../lib/terminals.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const READY = {state: 'ready_for_review', readyAt: 1, readyToSendAt: 1, manualOverride: false};
const CASES = [['open-question', 'Maple Freight', READY, 0], ['ready', 'Lumen Post', READY, 0], ['stopped', 'Iris Cloud', {reason: 'stopped', kept: true}, 3], ['check', 'Aurora Grid', {state: 'manual_submit_required', reason: 'captcha_runtime'}, 2],
  ['unsure', 'Harbor Mobility', {reason: 'submission_outcome_unknown', readyAt: 1}, 0]];   // words-ok: our own hand-off reason ids
const url = id => `https://jobs.state-watch.example/${id}`;
// Made and listed by the app's own list, so they carry exactly the fields the window gets (screen-one-state.test.js).
const SESSIONS = CASES.map(([id, company, background]) => {
  terminals.startForm({id, url: url(id), title: 'Platform Engineer', company});
  terminals.record(id).background = {mode: 'fill', state: 'needs_user_handoff', reason: '', readyAt: 0, dueAt: 0, manualOverride: true, ...background};
  return terminals.get(id);
});
const FORMS = CASES.map(([id, company, , left]) => ({id, url: url(id), title: `Platform Engineer at ${company}`, total: 8, left, ready: !left, missing: left ? ['Do you need a visa?'] : [], filled: [], optional: []}));
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({files: {'sessions.json': SESSIONS, 'review.json': FORMS}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=ready]').click();
    await kit.until(() => document.querySelectorAll('[data-group=submit] .ss-row').length === 2, 'the two rows of Ready to send');
    // The window's own clock is moved past the first minute and runs ten times faster with its long timers, so nothing here waits for it.
    const now = performance.now.bind(performance), later = window.setTimeout.bind(window), passes = [];
    performance.now = () => 61000 + now() * 10;
    window.setTimeout = (work, ms, ...rest) => { if (work.name === 'look') passes.push(ms); return later(work, ms >= 5000 ? ms / 10 : ms, ...rest); };
    const {reviewStates} = await import('./pages/session-needs.js');
    document.dispatchEvent(new Event('sessions-loaded'));   // a healthy reading; from here no event of the list
    reviewStates.set('open-question', {...reviewStates.get('open-question'), left: 1, ready: false, missing: ['Do you need a visa?']});   // the form's own report, as session-needs.js keeps it
    // Each pass of the watcher asks for the next one in 15 s, and in 5 s while it suspects something: a suspicion, then two passes with none, is a report made.
    await kit.until(() => passes.includes(5000) && passes.slice(-2).join() === '15000,15000', 'the watcher to suspect, then report', 90000);
    // A tab that says one more than the rows drawn (A66), planted by the number alone: the window's own draw does not run again until the check draws it again and finds the number and the rows agree (`repaired`).
    const mark = passes.length, pill = document.getElementById('pl-needs-count');
    pill.textContent = String(document.querySelectorAll('#ap-needs-sections .ss-row[data-key]').length + 1);
    pill.hidden = false;
    await kit.until(() => passes.slice(mark).includes(5000) && passes.slice(-2).join() === '15000,15000', 'the watcher to suspect the tab, then report', 90000);
    document.dispatchEvent(new Event('answer-refused'));   // a press on a row's question that the app refused (A61)
    await window.pilot.telemetryShown();   // an answer of the app after the report: its log line is written
    return document.querySelectorAll('[data-group=submit] .ss-row').length;
  }});
});

test('a required field that opens on a form in Ready to send, told only by the form\'s own report, and a tab whose number the rows under it do not match, are each reported once with their cause; the healthy rows stay silent and every row stays where it was', live, () => {
  const said = screen.log.filter(line => line.includes('[problem]')).map(line => JSON.parse(line.slice(line.indexOf('{'))));
  assert.deepEqual(said.map(({seconds, ...fields}) => fields).sort((a, b) => a.check.localeCompare(b.check)), [{session: '', signal: 'state', check: 'answer-not-asked', code: 'refused-press'}, {session: 'tab:needs', signal: 'state', check: 'counter-rows', code: 'repaired'}, {session: 'open-question', signal: 'state', check: 'ready-open-question', code: 'fields-left'}]); // sorted by check: the three come at their own moments
  assert.ok(said.filter(one => one.seconds !== undefined).every(one => one.seconds >= 5 && one.seconds < 60), `held ${said.map(one => one.seconds)} s`);
  assert.equal(screen.result, 2);
});
