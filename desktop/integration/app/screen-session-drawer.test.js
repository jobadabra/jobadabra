/* global document */
// Guard: release — the session drawer shows only what is left (owner via coordinator 27, 17 Dec 2026: "too much content/details shown at the same time. We should
// show only what's the most important/relevant to the user, and the rest of it to collapse/hide it"): one primary button, each count labeled once, the rest under a closed Details.
// Layer 2: the app's demo window, the demo's Acme Robotics session (2 answers left of a 9-field form).
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';
import fs from 'node:fs';
import {sessionDay} from '../../renderer/session-time.js';

// One fictional attempt whose receipt is unknown, beside the demo's sessions.
const OPENED = '2026-12-14T12:00:00Z';
const ATTEMPTED = '2026-12-15T12:00:00Z';
const UNSURE = {id: 'u1', url: 'https://jobs.example/u1', title: 'Staff Site Reliability Engineer', company: 'Fjord Analytics', status: 'input', note: 'Submit pressed', kind: 'form',
  startedAt: OPENED, endedAt: OPENED, live: false, background: {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: Date.parse(ATTEMPTED), readyAt: 0, dueAt: 0, manualOverride: false}};
const SESSIONS = [...JSON.parse(fs.readFileSync(new URL('../../demo/sessions.json', import.meta.url), 'utf8')), UNSURE];

const live = {skip: needsElectron.skip};
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({files: {'sessions.json': SESSIONS}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    const row = await kit.until(() => [...document.querySelectorAll('#ap-needs-sections .ss-row')].find(one => one.textContent.includes('Acme Robotics')), 'the Acme Robotics session');
    row.click();
    const drawer = document.getElementById('ss-drawer');
    await kit.until(() => !document.getElementById('ss-drawer-layer').hidden && document.querySelectorAll('#ss-needs .ss-need:not(.is-done)').length && document.getElementById('ss-next-title').textContent.trim(), 'the drawer and its list');
    const seen = node => !!node && node.getClientRects().length > 0 && !node.closest('[hidden]');
    const text = drawer.innerText;
    const card = document.getElementById('ss-needs-card');
    card.hidden = true;   // as renderChecking/renderWaiting do: the bar, now up by the title, goes with the list
    const barWithoutList = seen(document.getElementById('ss-needs-bar'));
    const countWithoutList = seen(document.getElementById('ss-needs-count'));
    card.hidden = false;
    const acme = {
      barWithoutList,
      countWithoutList,
      primaries: [...drawer.querySelectorAll('button.primary')].filter(seen).filter(button => !button.closest('.ss-need')).map(button => button.innerText.trim()),
      counts: (text.match(/\b\d+\s*\/\s*\d+\b|\b\d+ (?:of \d+ |remaining|actions? remaining|fields? left|answers?\b)/g) || []),
      status: document.getElementById('ss-next-title').innerText.trim(),
      completion: document.getElementById('ss-needs-count').innerText.trim(),
      folded: ['ss-form-card', 'ss-optional-card', 'ss-job', 'ss-steps-card'].filter(id => seen(document.getElementById(id))),
      detailsOpen: document.getElementById('ss-details-card').classList.contains('is-open'),
      viewJob: seen(document.getElementById('ss-view-job')),
      bar: seen(document.getElementById('ss-needs-bar')) && !!document.getElementById('ss-needs-bar').closest('.ss-drawer-head'),
    };
    document.getElementById('ss-drawer-close').click();
    const listButtons = [...document.querySelectorAll('#ap-needs-sections .ss-row[data-step=ConfirmSent] button:not(.ss-row-more)')].filter(seen);
    const listActions = listButtons.map(button => button.innerText.trim());
    listButtons[0].click();
    const day = await kit.until(() => document.getElementById('ss-sent-day'), 'the sent-on day');
    const outcomeButtons = [...document.querySelectorAll('#ss-actions button')];
    const initiallyVisible = seen(day);
    const attempt = kit.text('#ss-question');
    outcomeButtons[0].click();
    const dateRequested = seen(day);
    const unsure = {listActions, title: kit.text('#ss-next-title'), day: day.value, initiallyVisible, dateRequested, attempt, answers: outcomeButtons.map(button => button.innerText.trim()),
      primaries: [...drawer.querySelectorAll('button.primary')].filter(seen).map(button => button.innerText.trim())};
    return {...acme, unsure};
  }});
});

test('the drawer has one primary button outside the list rows', live, () => {
  assert.equal(probe.result.primaries.length, 1, probe.result.primaries.join(' | '));
});

test('an unconfirmed attempt opens for verification before the person records an individual outcome', live, () => {
  const {listActions, title, day, initiallyVisible, dateRequested, attempt, answers, primaries} = probe.result.unsure;
  assert.deepEqual(listActions, ['Verify outcome']);
  assert.equal(title, 'Verify outcome');
  assert.equal(day, '', 'no date is inferred');
  assert.equal(initiallyVisible, false);
  assert.equal(dateRequested, true);
  assert.ok(attempt.includes(`Attempted ${sessionDay(ATTEMPTED)}`));
  assert.deepEqual(answers, ['Confirmed sent', 'Confirmed not sent']);
  assert.deepEqual(primaries, []);
});

test('the drawer shows the remaining answers and the labeled completion count once each', live, () => {
  assert.match(probe.result.status, /2 answers/);
  assert.equal(probe.result.completion, '7 of 9 form items complete');
  assert.deepEqual(probe.result.counts, ['2 answers', '7 of 9 ']);
});

test('the rest waits under a closed Details; View job and the bar sit by the title', live, () => {
  assert.equal(probe.result.detailsOpen, false);
  assert.deepEqual(probe.result.folded, [], 'shown while Details is closed');
  assert.ok(probe.result.viewJob, 'View job beside the title');
  assert.ok(probe.result.bar, 'the bar under the status line');
  assert.equal(probe.result.barWithoutList, false, 'no bar while the list is hidden');
  assert.equal(probe.result.countWithoutList, false, 'no count while the list is hidden');
});
