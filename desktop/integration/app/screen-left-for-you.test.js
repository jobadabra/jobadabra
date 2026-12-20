/* global document */
// "Left for you:" in the drawer of a job stuck on an account page or a form it could not finish names what is left (20 Dec 2026, in the app's demo window).
// Why: the sentence was given to el() as a second content, which el() drops, so since #3432 the label stood there with nothing after it.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const NOW = new Date().toISOString(), live = {skip: needsElectron.skip};
const CASES = {'E2E Account Co': {stuck: 'account', stage: 'account', accountHost: 'jobs.e2e.test', accountNeeds: 'Choose a security question on the page'}, 'E2E Form Co': {stuck: 'incomplete', accountNeeds: 'Pick a department on the page'}};
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({timeout: 180000, files: {'sessions.json': Object.entries(CASES).map(([company, fields], at) => ({id: `left-${at}`, kind: 'form', url: `https://jobs.e2e.test/apply/${at}`, title: 'Platform Engineer', company, status: 'done', note: '', startedAt: NOW, ...fields}))},
    script: async kit => {
      await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
      await kit.go('sessions');
      (await kit.until(() => document.querySelector('#pl-needs, [data-stage=needs]'), 'the Needs you stage')).click();
      const out = {};
      for (const company of ['E2E Account Co', 'E2E Form Co']) {
        (await kit.until(() => [...document.querySelectorAll('.ss-row')].find(one => one.offsetParent && one.textContent.includes(company)), `the ${company} row`)).click();
        await kit.until(() => document.querySelector('#ss-drawer-layer')?.textContent.includes(company), `the ${company} drawer`);
        out[company] = document.getElementById('ss-question').textContent;
      }
      return out;
    }});
});

for (const [company, {accountNeeds}] of Object.entries(CASES)) {
  test(`${company}: the drawer names what is left`, live, () => assert.ok(probe.result[company].endsWith(`Left for you: ${accountNeeds}`), probe.result[company]));
}
