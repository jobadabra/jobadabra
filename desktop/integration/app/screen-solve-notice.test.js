/* global document, window */
// A notice about an application ("Solve" for a robot check) must show that application, also when a job's side panel is already open on Applying (renderer/pages/open-target.js).
// Seen in the practice app (31 Dec 2026): pressing "Solve" left a job's Description tab on screen, the application's panel hidden under it.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

let ran;

before(() => {
  if (needsElectron.skip) return;
  ran = probeWindow({settings: {store: 'sqlite'}, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=sessions]:not([hidden])'), 'the menu');
    const {openTarget} = await import('./pages/open-target.js');
    const {openJobPanel} = await import('./pages/job-panel.js');
    const session = await kit.until(async () => (await window.pilot.sessions()).find(each => each.id === 'd1'), 'the demo session');
    const job = (await window.pilot.jobs({limit: 5})).jobs[0];
    await kit.go('sessions');
    await openJobPanel(job, 'overview');
    /** Which side panel is in front where the application's panel sits. */
    const front = () => {
      const panel = document.querySelector('#ss-drawer');
      if (document.querySelector('#ss-drawer-layer').hidden) return '';
      const box = panel.getBoundingClientRect(), at = document.elementFromPoint(box.right - 40, box.top + box.height / 2);
      return at?.closest('#ss-drawer-layer') ? 'application' : at?.closest('#job-drawer-layer') ? 'job' : '';
    };
    openTarget({view: 'sessions', session: session.id});
    await kit.until(front, 'a side panel');
    return {front: front(), jobOpen: !document.querySelector('#job-drawer-layer').hidden};
  }});
});

test('a notice about an application shows its panel, not the job panel that was open', {skip: needsElectron.skip}, () => {
  assert.deepEqual(ran.result, {front: 'application', jobOpen: false});
});
