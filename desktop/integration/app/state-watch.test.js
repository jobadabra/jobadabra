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
const CASES = [['open-question', 'Maple Freight', READY, 1], ['ready', 'Lumen Post', READY, 0], ['stopped', 'Iris Cloud', {reason: 'stopped', kept: true}, 3], ['check', 'Aurora Grid', {state: 'manual_submit_required', reason: 'captcha_runtime'}, 2],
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
    // The window's own clock is moved, never waited for: past the first minute, then past the 5 s a wrong state must hold.
    const real = performance.now.bind(performance);
    let ahead = 61000;
    performance.now = () => real() + ahead;
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=ready]').click();
    await kit.until(() => document.querySelectorAll('[data-group=submit] .ss-row').length === 2, 'the two rows of Ready to send');
    const look = () => document.dispatchEvent(new Event('sessions-loaded'));
    for (let i = 0; i < 4; i++) { look(); ahead += 6000; }
    look();
    await window.pilot.telemetryShown();   // an answer of the app after the report: its log line is written
    return document.querySelectorAll('[data-group=submit] .ss-row').length;
  }});
});

test('Ready to send with a required field open is reported once with its cause; the healthy rows stay silent and every row stays where it was', live, () => {
  const said = screen.log.filter(line => line.includes('[problem]')).map(line => JSON.parse(line.slice(line.indexOf('{'))));
  assert.deepEqual(said.map(({seconds, ...fields}) => fields), [{session: 'open-question', signal: 'state', check: 'ready-open-question', code: 'fields-left'}]);
  assert.ok(said[0].seconds >= 5 && said[0].seconds < 30, `held ${said[0].seconds} s`);
  assert.equal(screen.result, 2);
});
