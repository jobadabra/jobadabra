/* global document, window */
// The mini-tour of a job's panel and "New in this version" on Focus, in the app's demo window, layer 2 (owner, 13 Dec 2026): each comes by itself through the real picker (JOBADABRA_DEMO_HINTS), and takes the day.
// Safety: no blocked action may be an application, and "Show me" turns nothing on.
// Job: serve stored answers
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let tour, news;

before(() => {
  if (needsElectron.skip) return;
  const jobs = JSON.parse(fs.readFileSync(new URL('../../demo/jobs.json', import.meta.url), 'utf8'));
  const run = (kept, script) => probeWindow({env: {JOBADABRA_DEMO_HINTS: '1'}, timeout: 180000, files: {'sessions.json': [], 'feature-hints.json': {days: ['2026-01-01'], ...kept},
    'view-cache/jobs.json': {at: '2026-01-01T00:00:00Z', workspace: 'demo', result: jobs}}, script});
  tour = run({news: ['legalStatements', 'applyForMe', 'readyTab']}, async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])') && window.__jp?.shared?.allJobs?.length, 'the menu and the jobs');
    await kit.go('jobs');
    const card = () => document.querySelector('.menu-tour'), panelOpen = () => !document.getElementById('job-drawer-layer').hidden, stops = [];
    await window.__jp.openJob('https://example.com/jobs/4');
    await kit.until(card, 'the mini-tour');
    for (let at = 0; at < 3; at += 1) {
      const lit = document.querySelector('.menu-tour-lit'), box = card().getBoundingClientRect();
      stops.push({title: card().querySelector('b').innerText, lit: lit?.dataset.jobTab, inside: box.left >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight, under: box.top >= lit.getBoundingClientRect().bottom});
      card().querySelector('.primary').click();
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const over = !card(), hint = !!document.querySelector('#job-panel .feature-hint'), free = await window.pilot.discovery({ask: 'free'}), again = await window.pilot.discovery({ask: 'tour', place: 'job'});
    window.__jp.showTour({own: window.__jp.miniStops('job')});
    document.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
    const escaped = {gone: !card(), panel: panelOpen()};
    return {stops, over, hint, free, again, escaped, severe: kit.severe('jobs')};
  });
  news = run({news: ['legalStatements']}, async kit => {
    await kit.until(() => window.__jp?.shared?.allJobs?.length, 'the app');
    await kit.go('focus');
    const card = () => document.querySelector('.news-card');
    await kit.until(card, 'the card');
    const rows = [...card().querySelectorAll('.news-row b')].map(node => node.innerText), severe = kit.severe('focus'), schedule = document.querySelector('[data-schedule="apply"]');
    const saved = async () => JSON.stringify((await window.pilot.state()).settings.schedule), before = await saved();
    card().querySelector('.news-row button').click();
    await kit.until(() => schedule.classList.contains('menu-tour-lit'), 'the schedule to light up');
    const opened = {shown: schedule.offsetParent !== null, same: await saved() === before};
    await kit.go('focus');
    await new Promise(resolve => setTimeout(resolve, 300));
    return {rows, severe, opened, back: !!card(), free: await window.pilot.discovery({ask: 'free'})};
  });
});

test('the first job opened after the first day: three stops, each card right under its tab', live, () => {
  const {stops, over, severe} = tour.result;
  assert.deepEqual(stops.map(stop => stop.lit), ['match', 'application', 'documents']);
  assert.ok(stops.every(stop => stop.inside && stop.under), JSON.stringify(stops));
  assert.equal(over, true);
  assert.deepEqual(severe, []);
});

test('it takes the day: no hint on the same job, no pop-up, and never a second time', live, () => {
  assert.deepEqual([tour.result.hint, tour.result.free, tour.result.again], [false, false, false]);
});

test('Esc ends the mini-tour and leaves the job open', live, () => {
  assert.deepEqual(tour.result.escaped, {gone: true, panel: true});
});

test('New in this version: Show me opens the place, changes nothing, and the card is gone', live, () => {
  const {rows, severe, opened, back, free} = news.result;
  assert.deepEqual(rows, ['Apply for me', 'Ready to send, in one tab']);
  assert.deepEqual([opened, back, free, severe], [{shown: true, same: true}, false, false, []]);
});

test('no application was asked for', live, () => {
  for (const {log} of [tour, news]) assert.deepEqual(log.filter(line => line.includes('a blocked action was called')), []);
});
