/* global document, window */
// Profile → About you in the real window (owner, 23 Dec 2026: Your details and What we learned are one tab): every detail and answer that was saved is on the list with its own words, looking around the tab
// changes none of them, and a line opens its own editor with that value in it. The renderer's own test (test/unit/renderer/known-about-you.test.js) covers the answers page's lines without a window.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const FACTS = {eligibility: [{label: 'Nationality', value: 'Romania'}, {label: 'United Kingdom', value: 'no, needs sponsorship', kind: 'per_country'}], availability: [{label: 'Notice period', value: '2 months'}],
  languages: [{label: 'English', value: 'C1'}, {label: 'Italian', value: 'B2'}]};
let seen;
before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({timeout: 180000, settings: {demoFacts: FACTS}, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    let settled = false;
    document.addEventListener('details-sorting', event => { if (!event.detail?.on) settled = true; });
    document.querySelector('.nav[data-view="settings"][data-settings="profile"]').click();
    await kit.until(() => document.querySelector('[data-settings-page="profile"]:not([hidden])'), 'the Profile page');
    document.querySelector('[data-profile-tab="details"]').click();
    await kit.until(() => settled && document.querySelectorAll('#setting-answers .known-row').length > 5, 'the list');
    await kit.until(() => document.querySelector('.cv-proposals-badge'), 'what the CV offers');
    const openAll = () => document.querySelectorAll('[data-known-all]').forEach(button => { if (!button.hidden && button.textContent === 'Show all') button.click(); });
    const rows = () => { openAll(); return [...document.querySelectorAll('#setting-answers .known-row')].map(row => `${row.querySelector('b').textContent} = ${row.children[1].textContent}`).sort(); };
    const saved = async () => JSON.stringify([await window.pilot.detailsFactsNow(), await window.pilot.contact(), await window.pilot.textOutline('answers')]);
    const boxes = () => [...document.querySelectorAll('[data-contact]')].filter(box => box.value && box.type !== 'hidden').map(box => box.value);
    const out = {rows: rows(), contact: boxes(), stored: await saved(), badgeSeen: document.querySelector('.cv-proposals-badge').getBoundingClientRect().height > 0};
    for (const view of ['check', 'guess', 'confirmed', 'all']) { document.querySelector(`#known-toolbar [data-view="${view}"]`).click(); await new Promise(done => setTimeout(done, 50)); }
    for (const tab of ['cv', 'details']) { document.querySelector(`[data-profile-tab="${tab}"]`).click(); await new Promise(done => setTimeout(done, 200)); }
    out.after = rows();
    out.storedAfter = await saved();
    out.bars = [...document.querySelectorAll('.page-save-bar')].filter(bar => !bar.hidden).length;
    [...document.querySelectorAll('#setting-answers .known-row')].find(row => row.querySelector('b').textContent === 'Notice period').querySelector('button').click();
    await kit.until(() => document.querySelector('#setting-availability.is-editing'), 'its editor');
    out.editor = {seen: document.querySelector('#setting-availability').getBoundingClientRect().height > 0, value: [...document.querySelectorAll('[data-facts="availability"] .fact-line')].map(line => [...line.querySelectorAll('input, select')].map(box => box.value).join(' ')).join(' | ')};
    out.tabs = [...document.querySelectorAll('[data-profile-tab]')].map(tab => tab.firstChild.textContent.trim());
    return out;
  }});
});

test('every saved detail is on the list with its value', needsElectron, async () => {
  const {rows, contact, tabs} = (await seen).result;
  assert.ok(tabs.includes('About you') && !tabs.some(tab => /Your details|What we learned/.test(tab)), tabs.join());
  for (const [name, value] of [['Nationality', 'Romania'], ['Notice period', '2 months'], ['English', 'C1'], ['Italian', 'B2']]) assert.ok(rows.some(row => row.startsWith(`${name} = `) && row.includes(value)), `${name}: ${rows.join(' · ')}`);
  assert.deepEqual(rows.filter(row => row.startsWith('LinkedIn = ')), ['LinkedIn = linkedin.com/in/alex-morgan'], 'kept in one of the two places: one line, never "Not set" beside it');
  assert.ok(contact.length > 2, 'contact fields are filled (positive control)');
  for (const value of contact) assert.ok(rows.some(row => row.includes(value)), `${value}: ${rows.join(' · ')}`);
});

test('looking around the tab changes no saved answer and leaves no draft', needsElectron, async () => {
  const {rows, after, stored, storedAfter, bars} = (await seen).result;
  assert.deepEqual(after, rows);
  assert.equal(storedAfter, stored);
  assert.equal(bars, 0);
});

test('a line opens its own editor with its value, and what the CV offers can be seen', needsElectron, async () => {
  const {editor, badgeSeen} = (await seen).result;
  assert.equal(editor.seen, true);
  assert.match(editor.value, /2/);
  assert.equal(badgeSeen, true);
});
