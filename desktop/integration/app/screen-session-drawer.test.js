/* global document */
// Guard: release — the session drawer shows only what is left (owner via coordinator 27, 17 Dec 2026: "too much content/details shown at the same time. We should
// show only what's the most important/relevant to the user, and the rest of it to collapse/hide it"): one primary button, the count said once, the rest under a closed Details.
// Layer 2: the app's demo window, the demo's Acme Robotics session (2 answers left of a 9-field form).
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    const row = await kit.until(() => [...document.querySelectorAll('#ss-list .ss-row')].find(one => one.textContent.includes('Acme Robotics')), 'the Acme Robotics session');
    row.click();
    const drawer = document.getElementById('ss-drawer');
    await kit.until(() => !document.getElementById('ss-drawer-layer').hidden && document.querySelectorAll('#ss-needs .ss-need:not(.is-done)').length && document.getElementById('ss-next-title').textContent.trim(), 'the drawer and its list');
    const seen = node => !!node && node.getClientRects().length > 0 && !node.closest('[hidden]');
    const text = drawer.innerText;
    const card = document.getElementById('ss-needs-card');
    card.hidden = true;   // as renderChecking/renderWaiting do: the bar, now up by the title, goes with the list
    const barWithoutList = seen(document.getElementById('ss-needs-bar'));
    card.hidden = false;
    return {
      barWithoutList,
      primaries: [...drawer.querySelectorAll('button.primary')].filter(seen).filter(button => !button.closest('.ss-need')).map(button => button.innerText.trim()),
      counts: (text.match(/\b\d+\s*\/\s*\d+\b|\b\d+ (?:of \d+ |remaining|actions? remaining|fields? left|answers?\b)/g) || []),
      status: document.getElementById('ss-next-title').innerText.trim(),
      folded: ['ss-form-card', 'ss-optional-card', 'ss-job', 'ss-steps-card'].filter(id => seen(document.getElementById(id))),
      detailsOpen: document.getElementById('ss-details-card').classList.contains('is-open'),
      viewJob: seen(document.getElementById('ss-view-job')),
      bar: seen(document.getElementById('ss-needs-bar')) && !!document.getElementById('ss-needs-bar').closest('.ss-drawer-head'),
    };
  }});
});

test('the drawer has one primary button outside the list rows', live, () => {
  assert.equal(probe.result.primaries.length, 1, probe.result.primaries.join(' | '));
});

test('what is left is counted once: the status line, nowhere else', live, () => {
  assert.match(probe.result.status, /2 answers/);
  assert.equal(probe.result.counts.length, 1, probe.result.counts.join(' | '));
});

test('the rest waits under a closed Details; View job and the bar sit by the title', live, () => {
  assert.equal(probe.result.detailsOpen, false);
  assert.deepEqual(probe.result.folded, [], 'shown while Details is closed');
  assert.ok(probe.result.viewJob, 'View job beside the title');
  assert.ok(probe.result.bar, 'the bar under the status line');
  assert.equal(probe.result.barWithoutList, false, 'no bar while the list is hidden');
});
