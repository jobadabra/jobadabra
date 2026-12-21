/* global document */
// A Needs you title opens read-only details for the exact checked job or existing application.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pack} from '../../lib/apply-readiness.js';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

test('Needs you titles open the matching saved details and are keyboard focusable', needsElectron, () => {
  const url = 'https://details.example.test/checked';
  const checked = {id: 1, code: 't1', title: 'Fixture Engineer', company: 'North Example', stage: 'Kit ready',
    status: 'saved', url, fit: 90, apply_readiness: pack({eligible: true, captcha: true, simple: false, questions: []})};   // words-ok: our own saved check fields
  const session = {id: 'held', kind: 'form', status: 'input', title: 'Fixture Engineer', company: 'South Example',
    url: 'https://details.example.test/held', note: 'Saved two answers.', startedAt: '2026-12-21T07:00:00.000Z', endedAt: null,
    background: {mode: 'fill', state: 'manual_submit_required', reason: 'captcha_runtime'}};   // words-ok: our own saved handoff fields
  const {result, host, log} = probeWindow({
    files: {'jobs.json': {jobs: [checked], total: 1, filtered: 1}, 'sessions.json': [session]},
    picture: 'needs-title-details',
    script: async kit => {
      await kit.go('jobs');
      await kit.until(() => document.querySelector('article.job-row'), 'the saved job');
      await kit.go('sessions');
      document.querySelector('[data-applying-tab=needs]').click();
      const row = key => [...document.querySelectorAll('#ap-needs-sections .ss-row')].find(node => node.dataset.key === key);
      const panel = () => document.getElementById('needs-title-details');
      await kit.until(() => row('https://details.example.test/checked') && row('held'), 'the two Needs you rows');
      const inspect = async (key, focus) => {
        const title = () => row(key)?.querySelector('button.ss-row-title');
        const trigger = title();
        if (!trigger) return {missingTitleButton: key};
        if (focus) {
          trigger.focus();
          document.dispatchEvent(new Event('applying-stage'));
        }
        const focusable = document.activeElement === title();
        title().click();
        const box = panel();
        if (!box?.open) return {missingDetailsPanel: key};
        const values = [...box.querySelectorAll('dd')].map(value => value.textContent);
        const heading = box.querySelector('h2').textContent;
        const company = box.querySelector('.dialog-lead').textContent;
        const controls = [...box.querySelectorAll('button, a, input')].map(node => node.getAttribute('aria-label'));
        box.querySelector('button').click();
        await kit.until(() => !panel(), 'the closed details panel');
        return {heading, company, values, controls, focusable, returned: document.activeElement === title()};
      };
      const checked = await inspect('https://details.example.test/checked', false);
      const held = await inspect('held', true);
      return {checked, held, needs: document.querySelector('[data-applying-tab=needs]').getAttribute('aria-selected'),
        jobDrawer: !document.getElementById('job-drawer-layer').hidden};
    },
  });
  assert.deepEqual(result.checked, {heading: 'Fixture Engineer', company: 'North Example',
    values: ['Application not started', 'Readiness check only', 'Readiness check saved'], controls: ['Close'], focusable: false, returned: true});
  assert.deepEqual(result.held, {heading: 'Fixture Engineer', company: 'South Example',
    values: ['Needs you', 'Background automation', 'Saved two answers.'], controls: ['Close'], focusable: true, returned: true});
  assert.equal(result.needs, 'true');
  assert.equal(result.jobDrawer, false);
  assert.equal(host.filter(call => call.api.includes('openExternal')).length, 0);
  assert.deepEqual(log.filter(line => line.includes('a blocked action was called')), []);
});
