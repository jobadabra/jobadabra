/* global document */
// Guard: release — an application that ended before it filled anything says the same thing on its Needs you row and in its drawer, with the same button (seen live, 21 Dec 2026, via coordinator 27: the row
// said "Finish the fields that are left", with no field to finish). Layer 2: the app's demo window with one fictional application per ending. No press here submits or opens a page.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
const CHROME = ['other', 'no-form', 'site_broken', 'incomplete'], HIDDEN = ['site_broken', 'no-form'];   // words-ok: our own ending ids
const session = (id, stuck, more = {}) => ({id, kind: 'form', url: `https://jobs.ending-rows.example/${id}`, title: 'Platform Engineer', company: `Fernweh ${id}`, status: 'done', stuck, stuckAt: NOW, events: [], note: '', question: '', startedAt: NOW, endedAt: null, ...more});
const SESSIONS = [...CHROME.map(stuck => session(`chrome-${stuck}`, stuck)),
  ...HIDDEN.map(stuck => session(`hidden-${stuck}`, stuck, {note: 'Nothing was filled or sent. Open the job and apply on the site yourself.', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'no_form', readyAt: 0, dueAt: 0, manualOverride: true}}))];   // words-ok: our own hand-off reason id
const OPEN = SESSIONS.filter(item => !item.background).map(({id, url}) => ({id, url, left: 0, total: 0, ready: false, states: {}, missing: [], filled: []}));   // their tabs are open and show no form
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({picture: 'ending-rows', files: {'sessions.json': SESSIONS, 'review.json': OPEN}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=needs]').click();
    const rows = () => [...document.querySelectorAll('#ap-needs-sections .ss-row')];
    await kit.until(() => rows().length >= 6, 'the six rows');
    const read = rows().map(row => ({id: row.dataset.key, section: row.closest('section').querySelector('h2').textContent, line: row.querySelector('.step-mark').dataset.tipWhole, button: row.querySelector('.ss-row-do').textContent.trim()}));
    for (const one of read) {
      rows().find(row => row.dataset.key === one.id).querySelector('.ss-row-top').click();
      const company = `Fernweh ${one.id}`;
      await kit.until(() => document.getElementById('ss-drawer').textContent.includes(company) && document.querySelector('#ss-actions button.primary'), `the drawer of ${one.id}`);
      one.drawer = {title: document.getElementById('ss-next-title').textContent.trim(), button: document.querySelector('#ss-actions button.primary').textContent.trim()};
      document.getElementById('ss-drawer-close').click();
    }
    return {read, severe: kit.severe('sessions')};
  }});
});

test('each ending: the row and the drawer say one thing and offer one button, under "Check or restart"', live, () => {
  const {read, severe} = screen.result;
  assert.equal(read.length, SESSIONS.length);
  for (const {id, section, line, button, drawer} of read) {
    assert.deepEqual({line, button}, {line: drawer.title, button: drawer.button}, id);
    assert.equal(section, 'Check or restart', id);
    assert.equal(button, id.startsWith('hidden') ? 'Open in my browser' : 'Open in Chrome', id);
  }
  assert.deepEqual(severe, []);
});
