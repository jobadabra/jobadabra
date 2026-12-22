/* global document, window */
// Applying screens, layer 2: the Jobs popup of "Check apply readiness", the session page's "Before you submit" strip, and a queued hidden-browser job whose link to the app
// is off. Moved from the e2e `apply` suite (1 Nov 2026) to the app's demo window on fictional jobs and sessions: nothing opens, fills or sends. What STAYS in e2e: every step that needs the
// extension on a form, the real read of a form, a tailored CV, a stage change or the hidden browser, and every safety step (Stop, bot checks, queues, Full automation, the quit). The
// Standard-automation silent card (link up, Chrome silent) is screen-apply-silent.test.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
// Twelve jobs with distinct fits, more than the 10 the popup takes (the e2e step's own twelve).
const FITS = [96, 93, 90, 88, 86, 84, 82, 80, 78, 76, 74, 72];
const JOBS = FITS.map((fit, index) => ({id: index + 1, code: `t${index + 1}`, title: `Triage Engineer ${index + 1}`, company: 'Triage Fixture Co', stage: 'Saved', location: 'Zurich', work_mode: 'Hybrid',
  url: `https://jobs.triage-fixture.example/roles/${index + 1}`, posted_at: '2099-01-01', first_seen_at: '2099-01-01', status: 'saved', fit, reason: 'A fictional match.', rank: 100 - index, skills: []}));
// A queued Background-automation form session; the app's link is switched off (demoLinkOff: lib/demo.js demoFormsOpen).
const QUEUED = {id: 'silent-fill', kind: 'form', url: 'https://jobs.e2e.test/apply/multistep', title: 'Multi Step Engineer', company: 'E2E Multistep Co', location: '', workMode: '', stage: '', stuck: '',
  inChrome: true, claudeId: '', asked: false, transcript: '', events: [], outcome: '', status: 'done', note: 'Form open in Chrome', question: '', answered: false, startedAt: NOW, endedAt: null,
  exitCode: null, needsYouSince: NOW, background: {mode: 'fill', state: 'queued', reason: '', readyAt: 0, dueAt: 0, manualOverride: false}};
// The Acme Robotics form's job is in the list, as the e2e step's job was: its CV row then says which CV goes in (a job not listed gets "Add this job" instead).
const demoJobs = JSON.parse(fs.readFileSync(new URL('../../demo/jobs.json', import.meta.url), 'utf8'));
const ACME = {...JOBS[0], id: 99, code: 'acme', title: 'Cloud Engineering Manager', company: 'Acme Robotics', url: 'https://jobs.example/acme/sre'};
const triageLayoutKit = () => ({triageLayout() {
  const dialog = document.getElementById('triage-dialog'), field = document.getElementById('triage-n'), row = field.parentElement;
  const d = dialog.getBoundingClientRect(), r = row.getBoundingClientRect(), f = field.getBoundingClientRect();
  const actions = [...dialog.querySelectorAll('#triage-close, #triage-start')].map(button => button.getBoundingClientRect());
  const hitsField = other => { const box = other.getBoundingClientRect(); return box.right > f.left && box.left < f.right && box.bottom > f.top && box.top < f.bottom; };
  return {fieldFocused: document.activeElement === field, footerInset: d.bottom - Math.max(...actions.map(box => box.bottom)), buttonsInside: actions.every(box => box.left >= d.left && box.right <= d.right),
    rowOverflow: row.scrollWidth > row.clientWidth, fieldInRow: f.left >= r.left && f.right <= r.right, fieldOverlap: [...row.children].some(other => other !== field && hitsField(other))};
}});
let popup, narrowPopup, strip, silent, rows, retry;

before(() => {
  if (needsElectron.skip) return;
  popup = probeWindow({use: [triageLayoutKit], files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => (window.__jp.shared.allJobs || []).length >= 12, 'the twelve jobs to be listed');
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open, 'the popup');
    const read = () => ({count: document.getElementById('triage-count').textContent.trim().split(' · ')[0], start: document.getElementById('triage-start').textContent.trim(), disabled: document.getElementById('triage-start').disabled});
    const layout = kit.triageLayout();
    const ask = async n => {
      const field = document.getElementById('triage-n');
      field.value = String(n); field.dispatchEvent(new window.Event('input', {bubbles: true}));
      await kit.until(() => document.getElementById('triage-start').textContent.trim() !== '' && read().count !== '', 'the popup to say how many');
      return read();
    };
    return {listed: (window.__jp.shared.allJobs || []).length, fields: document.querySelectorAll('#triage-dialog input').length, layout, ten: await ask(10), three: await ask(3), fifty: await ask(50)};
  }});
  narrowPopup = probeWindow({use: [triageLayoutKit], settings: {zoom: 0.8}, env: {JOBADABRA_SHOT_WIDTH: '320'}, files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => (window.__jp.shared.allJobs || []).length >= 12, 'the twelve jobs to be listed');
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open, 'the popup');
    return {viewport: window.innerWidth, ...kit.triageLayout()};
  }});
  rows = probeWindow({files: {'jobs.json': {jobs: JOBS.map(job => ({...job, stage: null, status: 'unreviewed'})), total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 12, 'the twelve job rows');
    const all = [...document.querySelectorAll('article.job-row')];
    const kitless = all.filter(row => !/📝 Kit/.test(row.textContent));
    const first = kitless[0];
    first.querySelector('[aria-label="More actions"]').click();
    const items = await kit.until(() => [...document.querySelectorAll('[role="menuitem"]')].map(item => item.textContent.trim()).filter(Boolean), 'the ⋯ menu');
    const heading = [...document.querySelectorAll('.ui-menu-heading')].map(item => item.textContent.trim());
    const current = [...document.querySelectorAll('[role="menuitem"][aria-current="true"]')].map(item => item.querySelector('.ui-menu-label')?.textContent.trim());
    return {rows: all.length, kitless: kitless.length, buttons: kitless.map(row => ({label: row.querySelector('.row-main')?.textContent.trim(), cls: row.querySelector('.row-main')?.className || '', prepare: /Prepare/.test(row.textContent)})), items, heading, current,
      modes: [...document.querySelectorAll('[role="menuitem"] .ui-menu-label')].map(item => item.textContent.trim())};
  }});
  // Apply on a saved job without a kit prepares first; the demo refuses the draft (lib/apply-handlers.js demoPress: Apply readiness's kit, blocked in the demo), so the kit "cannot be drafted": the button says Retry apply and applyOne is never called.
  retry = probeWindow({files: {'jobs.json': {jobs: JOBS.map(job => ({...job, stage: null, status: 'unreviewed'})), total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => document.querySelectorAll('article.job-row').length >= 12, 'the twelve job rows');
    const rowOf = url => [...document.querySelectorAll('article.job-row')].find(item => item.dataset.url === url);
    const url = [...document.querySelectorAll('article.job-row')].find(item => !/📝 Kit/.test(item.textContent)).dataset.url;
    const before = rowOf(url).querySelector('.row-main').textContent.trim();
    rowOf(url).querySelector('.row-main').click();
    const after = await kit.until(() => { const now = rowOf(url).querySelector('.row-main').textContent.trim(); return now === 'Retry apply' ? now : ''; }, 'the button to say Retry apply');
    return {before, after};
  }});
  strip = probeWindow({files: {'jobs.json': {...demoJobs, jobs: [...demoJobs.jobs, ACME]}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('jobs');
    await kit.until(() => (window.__jp.shared.allJobs || []).some(job => job.code === 'acme'), 'the Acme Robotics job to be listed');
    await kit.go('sessions');
    const row = await kit.until(() => [...document.querySelectorAll('#ss-grid .ss-row')].find(one => one.textContent.includes('Acme Robotics')), 'the Acme Robotics session');
    row.click();
    // The knockout is marked on its own row of the one list, the CV in Details (owner, 9 Dec 2026: "the visa question appears twice"; Tailor and Check match in ⋯).
    const knocked = await kit.until(() => document.querySelector('#ss-needs .ss-need.is-knockout'), 'the knockout row of the list');
    const cv = await kit.until(() => [...document.querySelectorAll('#ss-job .ss-job-words span')].find(line => /CV/.test(line.textContent)), 'the CV line in Details');
    return {mark: knocked.querySelector('.ss-knock-mark')?.getAttribute('aria-label') || '', knock: knocked.innerText.replace(/\s+/g, ' '), cv: cv.textContent.replace(/\s+/g, ' '), knocks: document.querySelectorAll('#ss-needs .ss-need.is-knockout').length};
  }});
  silent = probeWindow({settings: {demoLinkOff: true, apply: {mode: 'fill', chosenAt: NOW}}, files: {'sessions.json': [QUEUED]}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    const row = await kit.until(() => [...document.querySelectorAll('#ss-grid .ss-row')].find(one => one.textContent.includes('E2E Multistep Co')), 'the queued session');
    const pill = row.innerText.replace(/\s+/g, ' ');
    row.click();
    await kit.until(() => /can't hear/i.test(document.getElementById('ss-next-title')?.innerText || ''), 'the card to say why it waits');
    const text = id => (document.getElementById(id)?.innerText || '').replace(/\s+/g, ' ').trim();
    return {pill, title: text('ss-next-title'), question: text('ss-question'), buttons: [...document.querySelectorAll('#ss-actions button')].map(button => button.innerText.trim())};
  }});
});

test('the Jobs popup has one field, the first N best matching jobs not checked before, and says how many', live, () => {
  const {listed, fields, layout, ten, three, fifty} = popup.result;
  assert.equal(listed, 12);
  assert.equal(fields, 1, 'the popup has more than one field');
  assert.equal(layout.fieldFocused, true, 'opening the popup focuses the number field');
  assert.ok(layout.footerInset >= 12, `the Check button is ${layout.footerInset}px from the dialog bottom`);
  assert.equal(layout.buttonsInside, true, 'the footer buttons stay inside the dialog');
  assert.equal(layout.rowOverflow, false, 'the count row fits inside the dialog');
  assert.equal(layout.fieldInRow, true, 'the number field stays inside its row');
  assert.equal(layout.fieldOverlap, false, 'the number field does not overlap either label');
  assert.deepEqual([ten.count, ten.start], ['10 jobs', 'Check 10 jobs']);
  assert.deepEqual([three.count, three.start], ['3 jobs', 'Check 3 jobs']);
  assert.deepEqual([fifty.count, fifty.start], ['12 jobs not checked yet', 'Check 12 jobs'], 'asking for more than there are says so');
});

test('the Jobs popup keeps its number row and footer contained at a narrow window width', live, () => {
  const {viewport, fieldFocused, footerInset, buttonsInside, rowOverflow, fieldInRow, fieldOverlap} = narrowPopup.result;
  assert.equal(viewport, 400, 'the fixture opens at the narrow 320-DIP window width with the app zoom');
  assert.equal(fieldFocused, true, 'opening the popup focuses the number field');
  assert.ok(footerInset >= 12, `the Check button is ${footerInset}px from the dialog bottom`);
  assert.equal(buttonsInside, true, 'the footer buttons stay inside the dialog');
  assert.equal(rowOverflow, false, 'the number row fits inside the dialog');
  assert.equal(fieldInRow, true, 'the number field stays inside its row');
  assert.equal(fieldOverlap, false, 'the number field does not overlap either label');
});

test('the session page says it too: the knockout question still the person\'s is marked once, on its row, and Details says which CV goes in', live, () => {
  assert.match(strip.result.mark, /Can reject you automatically/i);   // the words are the mark's tooltip (owner, 22 Dec 2026)
  assert.match(strip.result.knock, /sponsorship/i);
  assert.equal(strip.result.knocks, 1, 'the visa question is listed once');
  assert.match(strip.result.cv, /general CV|tailored to this job is ready/i, `Details says which CV goes in: ${strip.result.cv}`);
});

test("a silent Chrome in Background automation: a queued hidden-browser job says why it waits when the app's link is off, and never talks of the person's Chrome", live, () => {
  const {pill, title, question, buttons} = silent.result;
  assert.match(pill, /Connection off/);
  assert.match(title, /can't hear/i);
  assert.doesNotMatch(`${title} ${question} ${pill}`, /Chrome isn't reporting|Tab not found|Checking Chrome|Waiting for Chrome/i);
  assert.doesNotMatch(question, /Chrome/, 'a hidden-browser card names the person\'s Chrome');
  assert.deepEqual(buttons, ['Stop'], 'the only way on is Stop; nothing can submit while the link is off');
});

test('Apply on a saved job without a kit prepares first, and when the kit cannot be drafted says Retry apply and opens nothing', live, () => {
  assert.equal(retry.result.before, 'Apply in Chrome');
  assert.equal(retry.result.after, 'Retry apply');
  const called = retry.log.filter(line => line.includes('a blocked action was called')).map(line => /"name":"(\w+)"/.exec(line)?.[1]);
  assert.deepEqual(called, ['applyReadiness'], 'the press must get the kit through Apply readiness once and open no form (applyOne)');
});

// Owner, 8 Nov 2026 (R2, "Yes, as drawn"): a job's ⋯ menu offers each built Apply mode for this job only, under one heading, the saved mode marked (the pick never writes Settings: test/unit/main/apply-one-follows-mode.test.js).
test("a job's ⋯ menu offers the Apply modes for this job, the saved one marked", live, () => {
  const {heading, current, modes} = rows.result;
  assert.deepEqual(heading, ['Apply to this job with']);
  assert.deepEqual(modes.slice(0, 3), ['Background automation', 'Standard automation', 'Full automation'], 'the hidden browser first, then Chrome, then Full automation');
  assert.equal(current.length, 1, `one mode is the saved one: ${current}`);
});

test('a scored job without a kit offers Apply and keeps preparation out of its menu', live, () => {
  const {rows: shown, kitless, buttons, items} = rows.result;
  assert.equal(shown, 12);
  assert.ok(kitless > 0, 'no kitless job in the list to check');
  assert.deepEqual(buttons.filter(button => !/^Apply( in Chrome| in background| automatically)?$/.test(button.label) || !/state-apply/.test(button.cls) || button.prepare), [], 'a job without a kit does not show a plain Apply button (its label names the saved mode)');
  assert.equal(items.some(text => /Prepare only|Redraft kit/.test(text)), false, 'preparation is automatic, not a separate menu action');
});
