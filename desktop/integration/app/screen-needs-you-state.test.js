/* global document */
// Guards the Needs you row's mode, page availability and last recorded step on synthetic jobs.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const url = id => `https://jobs.example.test/${id}`;
const startedAt = '2026-12-20T09:00:00Z';
const session = (id, title, more) => ({id, title, url: url(id), company: 'Example Works', kind: 'form', status: 'input', note: '', startedAt, ...more});
const handed = {mode: 'fill', state: 'needs_user_handoff'};
const sessions = [
  session('live', 'Platform Engineer', {stage: 'form'}),
  session('closed', 'Systems Engineer', {background: {...handed, reason: 'app_closed', kept: true}}),
  session('remote', 'Infrastructure Engineer', {background: {...handed, mode: 'auto', reason: 'server_needs_you', server: {why: 'check'}}}),
  session('unknown', 'Reliability Engineer', {background: {...handed, reason: 'captcha_runtime'}}), // words-ok: fixture's own reason id
];
const job = {id: 1, code: 'demo1', url: url('preflight'), title: 'Operations Engineer', company: 'Example Works', status: 'unreviewed', fit: 82,
  apply_readiness: JSON.stringify({v: 2, read: {eligible: true, captcha: true, why: 'check', simple: false}})}; // words-ok: stored readiness result
const files = {'sessions.json': sessions, 'jobs.json': {jobs: [job], total: 1, filtered: 1},
  'review.json': [{id: 'live', url: url('live'), total: 3, left: 1, states: {}}]};
let rows;

before(() => {
  if (needsElectron.skip) return;
  rows = probeWindow({files, picture: 'needs-you-state', timeout: 45000,
    env: {JOBADABRA_E2E: '1', JOBADABRA_SMOKE_SELECTOR: '#ap-needs-sections'}, script: async kit => {
    const {shared} = await import('./pages/shared.js');
    const {paintReady} = await import('./pages/ready-tab.js');
    const {renderSessionPage} = await import('./pages/session-log.js');
    const preflight = 'https://jobs.example.test/preflight';
    const nav = await kit.until(() => shared.allJobs.some(job => job.url === preflight) && shared.formsOpen?.ids.includes('live')
      && document.querySelector('.nav[data-view=sessions]:not([hidden])'), 'Applying and its synthetic page and readiness reports');
    nav.click();
    document.querySelector('[data-applying-tab=needs]').click();
    paintReady();
    renderSessionPage();
    const row = key => document.querySelector(`#ap-needs-sections [data-key="${key}"]`);
    const keys = [preflight, 'live', 'closed', 'remote', 'unknown'];
    const missing = keys.filter(key => !row(key));
    if (missing.length) throw new Error(`Missing Needs you rows: ${missing.join(', ')}`);
    return Object.fromEntries(keys.map(key => [key, {
      state: row(key).querySelector('.ss-row-context')?.textContent || '',
      last: row(key).querySelector('.ss-row-last')?.textContent || '',
      next: row(key).querySelector('.ss-row-next')?.textContent || '',
    }]));
  }}).result;
});

test('a readiness check does not claim an application has started', needsElectron, () => {
  assert.deepEqual([rows[job.url].state, rows[job.url].last], ['Readiness only · Application not started', 'Last step: Readiness checked']);
});

test('a confirmed live page shows last form progress even without a recorded mode', needsElectron, () => {
  assert.equal(rows.live.state, 'Mode unknown · Live page');
  assert.match(rows.live.last, /2 of 3/i);
});

test('a closed form names the expired page and what is saved', needsElectron, () => {
  assert.equal(rows.closed.state, 'Background automation · Page closed');
  assert.equal(rows.closed.last, 'Last step: Recovery copy saved');
  assert.match(rows.closed.next, /answers are kept/i);
});

test('a remote check explains that its interactive page is unavailable here', needsElectron, () => {
  assert.equal(rows.remote.state, 'Full automation · Remote page unavailable here');
  assert.equal(rows.remote.last, 'Last step: Reached a human check');
});

test('a handoff alone is not evidence of a live page', needsElectron, () => {
  assert.equal(rows.unknown.state, 'Background automation · Page status unknown');
  assert.match(rows.unknown.last, /^Last step: /);
});
