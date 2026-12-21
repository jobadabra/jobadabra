/* global document, window */
// Guard: release — Applying's stage tabs work from the keyboard and with a drawer open (owner on 0.9.85: "it blocked the tabs for me"), and "Check later"
// closes the drawer and keeps the unanswered "was it sent?" where it was.
// Layer 2: the app's demo window, the demo's sessions plus one fictional attempt whose receipt is unknown.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const UNSURE = {id: 'u1', url: 'https://jobs.example/u1', title: 'Staff Site Reliability Engineer', company: 'Fjord Analytics', status: 'input', note: 'Submit pressed', kind: 'form',
  startedAt: '2026-12-14T12:00:00Z', endedAt: '2026-12-14T12:00:00Z', live: false,
  background: {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: Date.parse('2026-12-15T12:00:00Z'), readyAt: 0, dueAt: 0, manualOverride: false}};
const SESSIONS = [...JSON.parse(fs.readFileSync(new URL('../../demo/sessions.json', import.meta.url), 'utf8')), UNSURE];

const live = {skip: needsElectron.skip};
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({files: {'sessions.json': SESSIONS}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    const tabs = () => [...document.querySelectorAll('[data-applying-tab]')];
    const chosen = () => tabs().find(one => one.getAttribute('aria-selected') === 'true').dataset.applyingTab;
    const unsure = () => [...document.querySelectorAll('#ap-needs-sections .ss-row')].find(one => one.textContent.includes('Fjord Analytics'));
    const layer = document.getElementById('ss-drawer-layer');
    tabs()[0].click();
    const press = key => { document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {key, bubbles: true})); return {chosen: chosen(), focused: document.activeElement.dataset.applyingTab, stops: tabs().filter(one => one.tabIndex === 0).map(one => one.dataset.applyingTab)}; };
    tabs()[0].focus();
    const keys = [press('ArrowRight'), press('End'), press('ArrowRight'), press('ArrowLeft'), press('Home')];
    tabs()[0].click(); tabs()[0].focus();
    const withKey = init => { document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true, ...init})); return chosen(); };
    const modified = ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'].map(name => withKey({[name]: true}));
    const labelled = document.getElementById('ss-apps').getAttribute('aria-labelledby');
    tabs()[1].click();
    (await kit.until(unsure, 'the unsure row')).click();
    const later = await kit.until(() => [...document.querySelectorAll('#ss-actions button')].find(one => one.textContent.trim() === 'Check later'), 'Check later');
    later.click();
    const deferred = {closed: layer.hidden, kept: !!unsure(), stage: chosen()};
    unsure().click();
    await kit.until(() => !layer.hidden, 'the drawer again');
    const box = tabs()[0].getBoundingClientRect(), at = {clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true};
    document.getElementById('ss-drawer-backdrop').dispatchEvent(new window.MouseEvent('click', at));
    return {keys, modified, labelled, deferred, pressed: {closed: layer.hidden, stage: chosen()}};
  }});
});

test('the arrows, Home and End move between the stage tabs; one tab is in the tab order', live, async () => {
  const {keys, labelled} = (await probe).result;
  assert.deepEqual(keys.map(step => step.chosen), ['needs', 'sent', 'filling', 'sent', 'filling']);
  for (const step of keys) assert.deepEqual([step.focused, step.stops], [step.chosen, [step.chosen]]);
  assert.equal(labelled, 'ss-tab-filling');
});

test('"Check later" closes the drawer and the question stays in Needs you', live, async () => {
  assert.deepEqual((await probe).result.deferred, {closed: true, kept: true, stage: 'needs'});
});

test('a press on a stage tab while a drawer is open closes it and shows that stage', live, async () => {
  assert.deepEqual((await probe).result.pressed, {closed: true, stage: 'filling'});
});

test('an arrow with Alt, Ctrl, Cmd or Shift held leaves the stage alone', live, async () => {
  assert.deepEqual((await probe).result.modified, ['filling', 'filling', 'filling', 'filling']);
});
