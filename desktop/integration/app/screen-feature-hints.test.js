/* global document, window */
// The feature hints in the app's demo window, layer 2 (owner, 13 Dec 2026): three strong matches, a job opened, the line that offers Tailor CV, Not now, and nothing more that day.
// The real picker (lib/feature-hints.js) answers through the real channel, on the demo's jobs (JOBADABRA_DEMO_HINTS, lib/discovery-handlers.js). Safety: no blocked action may be an application.
// Job: serve stored answers
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let screen;

before(() => {
  if (needsElectron.skip) return;
  const jobs = JSON.parse(fs.readFileSync(new URL('../../demo/jobs.json', import.meta.url), 'utf8'));
  screen = probeWindow({env: {JOBADABRA_DEMO_HINTS: '1'}, timeout: 180000, files: {'sessions.json': [], 'feature-hints.json': {days: ['2026-01-01'], toured: ['job', 'interviews', 'sessions', 'profile'], news: ['applyForMe', 'readyTab']},
    'view-cache/jobs.json': {at: '2026-01-01T00:00:00Z', workspace: 'demo', result: jobs}}, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])') && window.__jp?.shared?.allJobs?.length, 'the menu and the jobs');
    await kit.go('jobs');
    const line = () => document.querySelector('#job-panel .feature-hint'), open = url => window.__jp.openJob(url);
    await open('https://example.com/jobs/4');
    await kit.until(line, 'the hint on the job');
    const first = {feature: line().dataset.hint, text: line().innerText, buttons: [...line().querySelectorAll('button')].map(button => button.innerText), severe: kit.severe('jobs')};
    document.querySelectorAll('#job-panel .jd-tabs button')[1].click();
    const otherTab = !!line();
    line().querySelector('.link').click();
    await kit.until(() => !line(), 'the line to go after Not now');
    await open('https://example.com/jobs/4');
    const again = await window.pilot.discovery({ask: 'hint', place: 'job', url: 'https://example.com/jobs/4', from: 78, to: 86});
    const popup = await window.pilot.discovery({ask: 'free'}), back = !!line();

    // The other lines, drawn from a hint as the picker gives it: where each sits, and what its button starts.
    document.getElementById('job-drawer-layer').hidden = true;
    const {drawHint} = window.__jp;
    drawHint('jobs', {feature: 'fact', fact: 'languages', count: 3, language: 'de'});
    const languages = document.querySelector('.view[data-view="jobs"] .feature-hint').innerText;
    drawHint('jobs', {feature: 'batch', count: 4});
    const batch = {text: document.querySelector('.view[data-view="jobs"] .feature-hint').innerText, under: document.querySelector('.view[data-view="jobs"] .feature-hint').previousElementSibling?.id};
    document.querySelector('.view[data-view="jobs"] .feature-hint .secondary').click();
    await kit.until(() => document.querySelector('dialog[open]'), 'Apply to jobs to open');
    batch.gone = !document.querySelector('.view[data-view="jobs"] .feature-hint');
    document.querySelector('dialog[open]').close();
    await kit.go('interviews');
    await kit.until(() => !document.getElementById('iv-glance-prep').hidden, 'the Prep button');
    const prepShown = () => document.getElementById('iv-glance-prep').offsetParent !== null;
    drawHint('interviews', {feature: 'prep', company: 'Lumen Data', item: {}});
    const prep = {aside: !prepShown(), severe: kit.severe('interviews')};
    drawHint('interviews', null);
    prep.back = prepShown();
    drawHint('interviews', {feature: 'record', company: 'Lumen Data'});
    document.querySelector('#iv-tab-overview .feature-hint .secondary').click();
    return {first, otherTab, again, popup, back, languages, batch, prep, focused: document.activeElement.id, recording: document.getElementById('iv-consent').checked};
  }});
});

test('three strong matches and a job with something to gain: the line offers Tailor CV with the job\'s own numbers', live, () => {
  const {first, otherTab} = screen.result;
  assert.equal(first.feature, 'tailor');
  assert.match(first.text, /Tailor your CV to this job[\s\S]*from 78 to 86/);
  assert.deepEqual(first.buttons, ['Not now', 'Try it']);
  assert.equal(otherTab, true, 'it stays on the job\'s other tabs');
  assert.deepEqual(first.severe, []);
});

test('Not now: gone, and nothing else unasked that day, a pop-up included', live, () => {
  assert.deepEqual([screen.result.again, screen.result.popup, screen.result.back], [null, false, false]);
});

test('languages postings ask for: the language by its name, and jobs, not forms', live, () => {
  assert.match(screen.result.languages, /Add your languages once\s+German: 3 jobs ask for it\./);
});

test('Apply to several: under the notice bar; its button opens Apply to jobs, nothing more', live, () => {
  assert.match(screen.result.batch.text, /You applied to 4 jobs one by one/);
  assert.deepEqual([screen.result.batch.under, screen.result.batch.gone], ['jobs-suggestions', true]);
});

test('the Prep button steps aside while its hint shows; Record leads to the consent box and does not tick it', live, () => {
  assert.deepEqual(screen.result.prep, {aside: true, back: true, severe: []});
  assert.deepEqual([screen.result.focused, screen.result.recording], ['iv-consent', false]);
});

test('no application was asked for', live, () => {
  assert.deepEqual(screen.log.filter(line => line.includes('a blocked action was called')), []);
});
