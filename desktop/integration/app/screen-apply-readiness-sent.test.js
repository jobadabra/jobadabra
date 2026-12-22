/* global document, KeyboardEvent */
// A sent job's Apply readiness says it was sent and offers no check (A184, owner, 22 Dec 2026: "if a form was succesffullly sent. APply readiness shuold say so"). Layer 2: the app's demo window.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {pack} from '../../lib/apply-readiness.js';
import {readFromJudge} from '../../lib/triage-read.js';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const job = (n, company, extra) => ({id: n, code: `s${n}`, title: `Sent Engineer ${n}`, company, location: 'Zurich', work_mode: 'Hybrid', url: `https://jobs.sent.example/roles/${n}`,
  posted_at: '2099-01-01', first_seen_at: '2099-01-01', stage: 'Applied', status: 'applied', applied_on: '2026-12-21', fit: 90 - n, reason: 'A fictional match.', rank: 100 - n, skills: [], ...extra});
const JOBS = [job(1, 'Northwind', {}), job(2, 'Contoso', {apply_readiness: pack(readFromJudge({botCheck: false, loginWall: false, accountCreation: false}, {allFactsSaved: true}), {posted: '2099-01-01'})})];
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 120000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    document.getElementById('filter-status').click();   // the list shows what is still open: sent jobs are ticked in
    (await kit.until(() => [...document.querySelectorAll('[role=menuitemcheckbox]')].find(node => /^Applied/.test(node.textContent.trim())), 'the Applied filter')).click();
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 2, 'the two job rows');
    const out = [];
    for (const url of ['https://jobs.sent.example/roles/1', 'https://jobs.sent.example/roles/2']) {
      [...document.querySelectorAll('article.job-row')].find(one => one.dataset.url === url).querySelector('.ui-more').click();
      const items = await kit.until(() => [...document.querySelectorAll('[role=menuitem]')], 'the ⋯ menu');
      const menu = items.map(node => node.textContent.trim());
      items.find(node => node.textContent.trim() === 'Open job page').click();
      const press = async label => (await kit.until(() => [...document.querySelectorAll('#job-drawer-layer button, #job-drawer-layer [role=tab]')].find(node => node.textContent.trim() === label), label)).click();
      await press('Application');
      await press('Apply readiness');
      const card = await kit.until(() => document.querySelector('#job-drawer-layer .jd-choice')?.parentElement, 'the Apply readiness part');
      const body = await kit.until(() => (/Sent|Not checked/.test(card.textContent) ? card.textContent.replace(/\s+/g, ' ') : ''), 'what it says');
      out.push({menu, body, buttons: [...card.querySelectorAll('button')].map(node => node.textContent.trim())});
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
      await kit.until(() => document.getElementById('job-drawer-layer').hidden, 'the drawer closed');
    }
    return out;
  }});
});

test('a sent job says when it was sent, offers no check in the drawer or the ⋯ menu, and keeps an earlier reading under it', live, () => {
  const [bare, checked] = screen.result;
  for (const one of [bare, checked]) {
    assert.match(one.body, /Sent on 21 Dec.*Nothing left to check/);
    assert.doesNotMatch(one.body, /Not checked yet|filled and sent/);
    assert.deepEqual(one.menu.filter(label => /readiness|missing|Check again/i.test(label)), []);
    assert.deepEqual(one.buttons.filter(label => /Check (apply readiness|again)/i.test(label)), []);
  }
  assert.match(checked.body, /What the check found before it was sent/);
  assert.doesNotMatch(bare.body, /What the check found before/);
});
