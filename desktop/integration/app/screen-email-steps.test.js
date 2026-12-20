/* global document */
// The drawer of the three steps that hang on an e-mail (20 Dec 2026, found by ar and 27), in the app's demo window: a job that takes applications by email gives its address and never
// "Reopen form" (it has no form); a code from the site's mail says where to type it; a mail that never came asks to confirm it. Each row and its drawer say the same step.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {MAIL_NEEDS} from '../../renderer/account-mail.js';
import {probeWindow} from './window-probe.js';

const NOW = new Date().toISOString(), live = {skip: needsElectron.skip};
const session = (id, company, fields) => ({id, kind: 'form', url: `https://jobs.e2e.test/apply/${id}`, title: 'Platform Engineer', company, status: 'done', note: '', startedAt: NOW, ...fields});
const account = {stuck: 'account', stage: 'account', accountState: 'confirm', accountHost: 'jobs.e2e.test'};
const CASES = {
  'E2E Mail Co': {fields: {stuck: 'email', accountNeeds: 'jobs@e2e.test'}, row: /takes applications by email/, says: /Send your CV and cover letter to jobs@e2e\.test/},
  'E2E Code Co': {fields: {...account, accountNeeds: MAIL_NEEDS.code}, row: /Type the code from the site’s email on its page/, says: /Type the code from the site’s email on its page/},
  'E2E Confirm Co': {fields: {...account, accountNeeds: MAIL_NEEDS.none}, row: /Confirm the email the site sent/, says: /Confirm the email the site sent/},
};
CASES['E2E Form Co'] = {fields: {stuck: 'incomplete', accountNeeds: 'Pick a department on the page'}, row: /Platform Engineer/, says: /Left for you: Pick a department on the page/};   // any other need is said whole, too
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({timeout: 180000, files: {'sessions.json': Object.entries(CASES).map(([company, {fields}], at) => session(`mail-${at}`, company, fields))},
    script: async kit => {
      await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
      await kit.go('sessions');
      (await kit.until(() => document.querySelector('#pl-needs, [data-stage=needs]'), 'the Needs you stage')).click();
      const out = {};
      for (const company of ['E2E Mail Co', 'E2E Code Co', 'E2E Confirm Co', 'E2E Form Co']) {
        const row = await kit.until(() => [...document.querySelectorAll('.ap-now .ss-row')].find(one => one.textContent.includes(company)), `the ${company} row`);
        const said = row.textContent;
        row.click();
        await kit.until(() => document.getElementById('ss-title')?.textContent.includes(company) || document.querySelector('#ss-drawer-layer')?.textContent.includes(company), `the ${company} drawer`);
        out[company] = {row: said, text: document.getElementById('ss-question').textContent, buttons: [...document.querySelectorAll('#ss-actions button')].map(button => button.innerText.trim()).filter(Boolean)};
      }
      return out;
    }});
});

for (const [company, {row, says}] of Object.entries(CASES)) {
  test(`${company}: the row and its drawer say the same step, and nothing offers to reopen a form`, live, () => {
    const seen = probe.result[company];
    assert.match(seen.row, row);
    assert.match(seen.text, says);
    assert.ok(seen.buttons.length > 0 && !seen.buttons.some(text => /Reopen/.test(text)), JSON.stringify(seen.buttons));
  });
}
