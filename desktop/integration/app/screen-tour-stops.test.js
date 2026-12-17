/* global document, window */
// Guard: release — every mini-tour still finds at least two of its stops on its own screen, so a layout change cannot make a tour quietly vanish (17 Dec 2026: the simpler
// Applying page dropped the next-step box and the Form completion card, and the Applying tour found no stop; then Applying moved the session into a drawer). Layer 2: the app's demo window, the real stops (pages/mini-tours.js).
// Also: the Applying tour ends on "Got it" (owner via the coordinator, 17 Dec 2026: "it appeared by itself … what should I understand from this?").
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])') && window.__jp?.shared?.allJobs?.length, 'the menu and the jobs');
    const found = {}, ids = stops => stops.map(stop => stop.id);
    await kit.go('jobs');
    window.__jp.openJob(window.__jp.shared.allJobs[0].url);
    found.job = ids(await kit.until(() => window.__jp.miniStops('job').length && window.__jp.miniStops('job'), 'the job panel\'s tour stops'));
    document.getElementById('job-drawer-layer').hidden = true;
    await kit.go('sessions');
    await kit.until(() => document.querySelector('#ss-grid .ss-row'), 'a session row');   // the tour is the page's: no session opened, the drawer stays shut
    const stops = await kit.until(() => window.__jp.miniStops('sessions').length && window.__jp.miniStops('sessions'), 'the Applying tour stops');
    found.sessions = ids(stops);
    // Walk the Applying tour to its end: its last button.
    window.__jp.showTour({own: stops});
    const card = await kit.until(() => document.querySelector('.menu-tour'), 'the tour card');
    const next = () => card.querySelector('.menu-tour-row .primary');
    const buttons = [];
    for (let step = 0; step < stops.length; step++) {
      await kit.until(() => card.isConnected && card.querySelector('small')?.textContent.startsWith(String(step + 1)) && next(), `step ${step + 1} (card ${card.isConnected ? card.innerText : 'closed'})`);
      buttons.push(next().textContent);
      next().click();
    }
    const ended = await kit.until(() => !document.querySelector('.menu-tour') && 'gone', 'the card to close');
    await kit.go('interviews');
    found.interviews = ids(await kit.until(() => window.__jp.miniStops('interviews').length && window.__jp.miniStops('interviews'), 'the Interviews tour stops'));
    document.querySelector('.nav[data-settings="profile"]').click();   // Profile is a Settings page with its own menu row
    found.profile = ids(await kit.until(() => window.__jp.miniStops('profile').length && window.__jp.miniStops('profile'), 'the Profile tour stops'));
    return {found, buttons, ended};
  }});
});

test('every mini-tour finds at least two of its stops on its own screen', live, () => {
  for (const place of ['job', 'sessions', 'interviews', 'profile']) assert.ok(screen.result.found[place].length >= 2, `${place}: ${screen.result.found[place]}`);
});

test('the Applying tour starts on Applying now and ends on "Got it"', live, () => {
  assert.equal(screen.result.found.sessions[0], 'sessionsList');
  assert.equal(screen.result.buttons.at(-1), 'Got it');
  assert.ok(screen.result.buttons.slice(0, -1).every(label => label === 'Next'), screen.result.buttons.join(' | '));
  assert.equal(screen.result.ended, 'gone');
});
