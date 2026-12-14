/* global document */
// The daily message's "See it" and "Answer" (lib/daily-parts.js, lib/app-links.js, renderer/pages/open-target.js): the link of one item opens that item in the window, and writes nothing.
// Owner, 14 Dec 2026: "Beside Done and Dismiss there should be 'See it'… I have no clue about what that job is about."
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {before, test} from 'node:test';
import {jobId} from '../../lib/daily-parts.js';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const demo = name => JSON.parse(fs.readFileSync(new URL(`../../demo/${name}`, import.meta.url), 'utf8'));
const MATCH = '5164bd4c94255a3d', ASKED = 'a'.repeat(32), LEAD = 'b'.repeat(32), NEWS = 'd'.repeat(32);   // the script below runs in the window: it writes them out
const jobs = demo('jobs.json'), focus = demo('focus.json'), [match, told] = jobs.jobs;
focus.items.find(item => item.kind === 'which_job').event_id = ASKED;
focus.items.push({...focus.items.find(item => item.kind === 'reply'), kind: 'details', page_id: LEAD, job_url: told.url, company: 'Osprey Agency', job: 'Reply from Osprey'});
focus.mail = [{event_id: NEWS, page_id: 'e'.repeat(32), kind: 'Rejected', company: told.company, job: told.title, job_url: told.url}];
const LINKS = {match: MATCH, news: NEWS, asked: ASKED, lead: LEAD, gone: 'c'.repeat(32)};
let ran;

before(() => {
  if (needsElectron.skip) return;
  ran = probeWindow({settings: {store: 'sqlite'}, files: {'focus.json': focus}, script: async kit => {
    const links = {match: '5164bd4c94255a3d', news: 'd'.repeat(32), asked: 'a'.repeat(32), lead: 'b'.repeat(32), gone: 'c'.repeat(32)};   // LINKS
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    const {openTarget} = await import('./pages/open-target.js');
    const panel = () => (document.querySelector('#job-drawer-layer:not([hidden])') ? document.querySelector('#job-panel').innerText.replace(/\s+/g, ' ') : '');
    const dialog = () => document.querySelector('dialog[open]')?.id || '';
    const out = {links};
    for (const [name, id] of Object.entries(links)) {
      openTarget({view: 'jobs', item: id});
      if (name !== 'gone') await kit.until(() => (['match', 'news'].includes(name) ? panel() : dialog()), `the link "${name}" to open its item`);
      else await new Promise(resolve => setTimeout(resolve, 1000));   // nothing to wait for: it must stay empty
      out[name] = {dialog: dialog(), panel: panel(), target: document.querySelector('#lead-target').value};
      document.querySelectorAll('dialog[open]').forEach(one => one.close());
      (await import('./pages/job-panel.js')).closeJobPanel();
    }
    return out;
  }});
});
const live = {skip: needsElectron.skip};

test('the links the test opens are the ones the daily message writes', live, () => {
  assert.equal(jobId(match.url), MATCH);
  assert.deepEqual(ran.result.links, LINKS);
});

test('See it on a new match and on a job e-mail opens that job', live, () => {
  assert.ok(ran.result.match.panel.includes(match.title), ran.result.match.panel.slice(0, 200));
  assert.ok(ran.result.news.panel.includes(told.title), ran.result.news.panel.slice(0, 200));
});

test('Answer opens the question itself, even when Focus does not draw its card', live, () => {
  assert.equal(ran.result.asked.dialog, 'reassign-dialog');
  assert.deepEqual([ran.result.lead.dialog, ran.result.lead.target], ['lead-dialog', told.url]);
});

test('an item answered meanwhile opens nothing on top of the page', live, () => {
  assert.deepEqual([ran.result.gone.dialog, ran.result.gone.panel], ['', '']);
});
