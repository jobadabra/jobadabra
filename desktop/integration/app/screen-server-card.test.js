/* global document */
// The card of an application our servers have, as drawn (renderer/pages/session-live.js): while they hold it, its one action is Stop, and Open in my browser is not offered, because there is no form to open yet; once they gave it
// back, Open in my browser is there and Stop is gone. Layer 2: the app's demo window.
// Guard: safety — without Stop the person could not keep our servers from sending an application.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
const session = (id, company, status, background) => ({id, kind: 'form', url: `https://jobs.e2e.test/apply/${id}`, title: 'Data Analyst', company, status, note: '', question: '', startedAt: NOW,
  background: {reason: '', readyAt: 0, dueAt: 0, manualOverride: false, ...background}});
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({timeout: 180000,
    files: {'sessions.json': [session('there', 'E2E Held Co', 'done', {mode: 'auto', state: 'cloud'}), session('back', 'E2E Filled Co', 'done', {mode: 'fill', state: 'needs_user_handoff', reason: 'filled_on_server'})]},
    script: async kit => {
      await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
      await kit.go('sessions');
      // A form our server filled with only Submit left is Ready to send's (the pipeline, owner 17 Dec 2026): it opens from that tab's Review and send; the one our servers still hold is a row.
      const review = company => { document.querySelector('[data-applying-tab="ready"]').click(); return [...document.querySelectorAll('#ready-groups .ss-row')].find(one => one.textContent.includes(company))?.querySelector('button'); };
      const rowOf = company => [...document.querySelectorAll('#ss-grid .ss-row')].find(one => one.textContent.includes(company)) || review(company);
      const actions = () => [...document.querySelectorAll('#ss-actions button')];
      const out = {};
      for (const company of ['E2E Filled Co', 'E2E Held Co']) {
        (await kit.until(() => rowOf(company), `the ${company} session`)).click();
        await kit.until(() => document.querySelector('#ss-next-title').textContent.includes('our servers') || document.querySelector('#ss-next-title').textContent.includes('Our servers'), `the ${company} card`);
        await kit.until(() => actions().length, `the actions of ${company}`);
        out[company] = {title: document.querySelector('#ss-next-title').textContent, actions: actions().map(button => button.innerText.trim())};
      }
      const stop = actions()[0];
      stop.click();
      out.pressed = stop.disabled;
      return out;
    }});
});

test('while our servers have it: Stop alone, and it can be pressed; given back: Open in my browser', live, () => {
  const {'E2E Held Co': held, 'E2E Filled Co': filled, pressed} = probe.result;
  assert.deepEqual(held, {title: 'Our servers have this application', actions: ['Stop']});
  assert.equal(pressed, true, 'the press is taken');
  assert.deepEqual(filled.actions, ['Open in my browser'], 'Skip is in the drawer\'s ⋯ (#ss-more; owner, 17 Dec 2026: one primary button, the rest in one menu)');
});
