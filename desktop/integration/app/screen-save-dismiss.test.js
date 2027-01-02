/* global document, innerHeight */
// Save and Dismiss are in sight on a New job, and Focus leads to what waits in Applying, layer 2: the app's demo window.
// Why (3 Jan 2027, seen in the owner's app): the ⋯ menu was cut at 420 px with Save and Dismiss below the cut, the job's page had neither, and Focus said "Nothing waits for you" beside the sidebar's "46 need you".
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import fs from 'node:fs';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const focus = JSON.parse(fs.readFileSync(new URL('../../demo/focus.json', import.meta.url), 'utf8'));
const JOB = {id: 1, code: 'k1', title: 'Platform Engineer', company: 'Keep fixtures', stage: null, location: 'Zurich', work_mode: 'Hybrid', url: 'https://jobs.keep.example/roles/1', posted_at: '2099-01-01',
  first_seen_at: '2099-01-01', status: 'unreviewed', fit: 88, reason: 'A fictional match.', rank: 100, skills: ['Go']};
let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({files: {'focus.json': {...focus, items: []}, 'jobs.json': {jobs: [JOB], total: 1, filtered: 1}}, timeout: 180000, script: async kit => {
    const shown = node => !!node && !node.hidden && node.getClientRects().length > 0;
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('focus');
    const line = await kit.until(() => document.querySelector('#focus-needs:not([hidden]) li'), 'the line to Applying');
    const focusSays = {line: line.textContent, badge: document.getElementById('nav-applying-badge').textContent, nothing: shown(document.getElementById('focus-empty'))};
    line.click();
    await kit.until(() => shown(document.getElementById('ap-needs-sections')), 'Applying on Needs you');
    await kit.go('jobs');
    const row = await kit.until(() => document.querySelector('#jobs-body .job-row'), 'a New job');
    row.querySelector('.ui-more').click();
    const menu = document.querySelector('.ui-menu:not(.is-picture)'), box = menu.getBoundingClientRect();
    const inSight = [...menu.querySelectorAll('button')].filter(each => { const at = each.getBoundingClientRect(); return at.top >= box.top && at.bottom <= Math.min(box.bottom, innerHeight); }).map(each => each.textContent);
    document.body.click();
    row.querySelector('.title-line a').click();
    const foot = () => [...document.querySelectorAll('#job-panel .jd-foot button')];
    await kit.until(() => foot().some(each => each.textContent === 'Save'), "Save on the job's page");
    const page = foot().map(each => each.textContent);
    return {focusSays, inSight, page};
  }}).result;
});

test('Focus with nothing of its own says how many wait in Applying, and leads there', live, () => {
  assert.ok(seen.focusSays.line.startsWith(`${seen.focusSays.badge} need`), JSON.stringify(seen.focusSays));
  assert.equal(seen.focusSays.nothing, false);
});

test('a New job shows Save and Dismiss in its menu without a scroll, and on its page', live, () => {
  for (const name of ['Save', 'Dismiss']) {
    assert.ok(seen.inSight.includes(name), `${name} in the menu: ${JSON.stringify(seen)}`);
    assert.ok(seen.page.includes(name), `${name} on the page: ${JSON.stringify(seen.page)}`);
  }
});
