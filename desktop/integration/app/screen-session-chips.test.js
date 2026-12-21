/* global document, getComputedStyle */
// The Sessions list's two chips in the app's demo window (owner, 5 Nov 2026, on a screenshot: "2 yellow chips. Looks bad", "text should start from the same vertical line"):
// in every state the mode is an outline, so the status is the only filled chip; each chip is one line; both chips' words start on one vertical line.
// Since the pipeline (owner, 17 Dec 2026: "kind of a pipeline", approved "Yes, ship it"): the stage is the tab and the status is the row's who-acts line, so a row has one chip, the mode's
// outline, never a filled one; the line under the company says who acts next ("Your turn: finish the form", "Filling — working on it, nothing to do").
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
const session = (id, company, background) => ({id, kind: 'form', url: `https://jobs.e2e.test/apply/${id}`, title: 'Platform Engineer', company, location: '', workMode: '', stage: '', stuck: '',
  inChrome: true, claudeId: '', asked: false, transcript: '', events: [], outcome: '', status: 'running', note: 'Filling started', question: '', answered: false, startedAt: NOW, endedAt: null,
  exitCode: null, needsYouSince: NOW, ...(background ? {background: {reason: '', readyAt: 0, dueAt: 0, manualOverride: false, ...background}} : {})});
const STATES = [['chip-handed', 'Handed Co', {mode: 'auto', state: 'needs_user_handoff', reason: 'stopped'}], ['chip-captcha', 'Captcha Co', {mode: 'auto', state: 'manual_submit_required', reason: 'captcha_runtime'}], ['chip-auto', 'Auto Co', {mode: 'auto', state: 'filling'}],
  ['chip-needs', 'Needs Co', {mode: 'fill', state: 'needs_user_handoff', reason: 'stopped'}], ['chip-fill', 'Fill Co', {mode: 'fill', state: 'filling'}], ['chip-queued', 'Queued Co', {mode: 'fill', state: 'queued'}],
  ['chip-chrome', 'Chrome Co', null]];
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({settings: {apply: {mode: 'fill', chosenAt: NOW}}, timeout: 180000, files: {'sessions.json': STATES.map(state => session(...state))},
    script: async kit => {
      await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
      await kit.go('sessions');
      const {sessionList} = await import('./pages/sessions.js');
      await kit.until(() => sessionList.length === 7, 'the seven sessions');
      const words = chip => { const range = document.createRange(); range.selectNodeContents([...chip.childNodes].find(node => node.nodeType === 3)); return range.getBoundingClientRect(); };
      const read = chip => ({text: chip.textContent, left: words(chip).left, height: words(chip).height, filled: getComputedStyle(chip).backgroundColor !== 'rgba(0, 0, 0, 0)'});
      return ['filling', 'needs'].flatMap(stage => {
        document.querySelector(`[data-applying-tab=${stage}]`).click();
        const rows = [...document.querySelectorAll('#ss-grid .ss-row')].filter(row => row.checkVisibility());
        return rows.map(row => { const [mode] = [...row.querySelectorAll('.ui-pill')]; return {mode: mode ? read(mode) : null, next: row.querySelector('.ss-row-next')?.textContent || '', stage: row.dataset.stage, line: mode ? parseFloat(getComputedStyle(mode).lineHeight) : 0}; });
      });
    }});
});

test('a row never stacks filled chips: its one chip is the mode\'s outline, and the status is its who-acts line', live, () => {
  assert.equal(probe.result.length, STATES.length);
  // Why-changed: a Needs you row had the mode's chip too — owner, 20 Dec 2026, on the render ("B, every button orange"): its one button says the step, so the tag goes from it.
  for (const {mode, stage, next} of probe.result) assert.equal(mode ? mode.filled : 'none', stage === 'needs' ? 'none' : false, next);
  const rows = probe.result.map(({mode, next, stage}) => `${mode?.text || 'no chip'} / ${next} / ${stage}`);
  assert.ok(rows.includes('no chip / Goes on with your saved answers and CV / needs'), `the owner's handed-over row: ${rows.join(' | ')}`);
  assert.ok(rows.some(row => row.startsWith('In your Chrome / ')), `a session with no hidden browser: ${rows.join(' | ')}`);
  assert.ok(rows.some(row => /working on it, nothing to do \/ filling$/.test(row)), `a row the app works on says so: ${rows.join(' | ')}`);
});

test('each chip is one line', live, () => {
  for (const {mode, line} of probe.result.filter(row => row.mode)) assert.ok(mode.height < line * 1.5, `${mode.text} wrapped: ${mode.height}px of text on ${line}px lines`);
});
