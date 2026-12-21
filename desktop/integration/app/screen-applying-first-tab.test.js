/* global document, window */
// Applying's first render keeps the selected stage and its rows in sync when a form needs attention.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

test('the first Applying render shows the Needs you row under its selected tab', needsElectron, () => {
  const session = {id: 'paused-form', kind: 'form', status: 'running', live: true, inChrome: true, stage: 'form',
    title: 'Fixture role', company: '', note: '', url: 'https://jobs.example.test/fixture', startedAt: new Date().toISOString()};
  const {result} = probeWindow({
    files: {'sessions.json': [session], 'review.json': []},
    script: async kit => {
      const {openView} = await import('./pages/nav.js');
      const {shared} = await kit.until(() => window.__jp?.sessions.some(item => item.id === 'paused-form') && window.__jp, 'the filling session');
      const selected = () => document.querySelector('[data-applying-tab][aria-selected="true"]')?.dataset.applyingTab;
      const before = selected() || shared.applyingStage || 'filling';
      // Chrome reports a paused tab before the person first opens Applying.
      shared.formsOpen = {...shared.formsOpen, paused: ['paused-form']};
      openView('sessions');
      // Read in the same turn as navigation so a later refresh cannot repair the first paint.
      const row = document.querySelector('#ss-grid .ss-row[data-stage="needs"]');
      return {
        before, selected: selected(),
        visibleRow: row?.checkVisibility() ? row.querySelector('.ss-row-role').textContent : null,
        fillingEmpty: document.getElementById('ss-empty').checkVisibility(),
      };
    },
  });
  assert.deepEqual(result, {before: 'filling', selected: 'needs', visibleRow: 'Fixture role', fillingEmpty: false});
});

test('keyboard selection paints the target stage immediately and closes a drawer from the previous stage', needsElectron, () => {
  const session = {id: 'unconfirmed', kind: 'form', status: 'done', note: '', title: 'Fixture role', company: 'Fable Systems',
    url: 'https://jobs.example.test/fixture', startedAt: new Date().toISOString(),
    background: {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: Date.now()}};
  const {result} = probeWindow({
    files: {'sessions.json': [session], 'review.json': []},
    script: async kit => {
      const {openSession} = await import('./pages/session-log.js');
      await kit.until(() => window.__jp?.sessions.some(item => item.id === 'unconfirmed'), 'the unresolved session');
      await openSession('unconfirmed');
      const drawer = document.querySelector('#ss-drawer-layer');
      const later = [...drawer.querySelectorAll('button')].find(button => button.textContent === 'Check later');
      later?.click();
      const deferred = {closed: drawer.hidden, preserved: window.__jp.sessions.some(item => item.id === 'unconfirmed')};
      await openSession('unconfirmed');
      const needs = document.querySelector('[data-applying-tab="needs"]');
      const filling = document.querySelector('#ss-list'), anyReplace = filling.replaceChildren.bind(filling);
      let fillingPaints = 0;
      filling.replaceChildren = (...nodes) => { fillingPaints += 1; return anyReplace(...nodes); };
      needs.focus();
      needs.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
      return {deferred, closed: drawer.hidden, selected: document.querySelector('[data-applying-tab][aria-selected="true"]')?.dataset.applyingTab,
        focused: document.activeElement.dataset.applyingTab, visible: !document.getElementById('ss-ready').hidden, fillingPaints};
    },
  });
  assert.deepEqual(result, {deferred: {closed: true, preserved: true}, closed: true, selected: 'ready', focused: 'ready', visible: true, fillingPaints: 0});
});
