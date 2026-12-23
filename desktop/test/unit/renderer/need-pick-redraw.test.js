// A pick made in a "Needs your attention" row survives the page's redraws until Use (applyflows run 40526061842, 27 Oct 2026: "2 months" picked,
// a redraw built a new box from the empty proposal, Use read "" and the row said "Write an answer first"). Plays pick → redraw → Use on the real row.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {rowPicks} from '../../../renderer/proposal-pick.js';

const body = install();
for (const id of ['job-drawer-backdrop', 'ss-loading', 'ss-empty', 'ss-grid', 'ss-refreshing', 'ss-title', 'ss-role', 'ss-status', 'ss-more', 'ss-stop', 'ss-cancel-all', 'ss-actions', 'ss-next-title', 'ss-next-state', 'ss-stage']) { const node = globalThis.document.createElement('div'); node.id = id; body.append(node); }   // elements the page's modules look up when imported
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => real(...args).unref(); }   // timers the page starts (usage-signals.js on import, Use's 5 s check) must not hold the test open
const filled = [];
let nextFill;
globalThis.window.pilot = new Proxy({sessionFillField: async (id, label, value, contact) => { filled.push([id, label, value, contact]); return nextFill || {ok: true}; }}, {get: (all, key) => all[key] || (async () => ({ok: true}))});
const {reviewStates} = await import('../../../renderer/pages/session-needs.js');
const {proposedRow} = await import('../../../renderer/pages/need-proposal.js');

const item = {id: 's1'}, label = 'Notice period';
const proposal = {value: '', options: ['Immediately', '1 month', '2 months'], from: 'None of this form\'s choices means "3 months": pick one', source: 'fill_tried', original: '3 months'};
const useOf = row => row.querySelectorAll('button').find(button => button.textContent === 'Use');

test('a redraw between the pick and Use keeps the pick: Use fills "2 months", not "Write an answer first"', async () => {
  filled.length = 0;
  const first = proposedRow(item, label, proposal);
  const menu = first.querySelector('select');
  menu.value = '2 months'; menu.dispatch('input');            // the person picks
  const redrawn = proposedRow(item, label, {...proposal});     // the page redraws before Use (late proposals, contact, choice lookup)
  assert.equal(redrawn.querySelector('select').value, '2 months');
  useOf(redrawn).click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(filled, [['s1', label, '2 months', false]]);
  assert.equal(proposedRow(item, label, {...proposal}).querySelector('select').value, '2 months');   // Use done: the form's value now comes from the `used` record
});

test('a typed answer in a text box survives a redraw too', () => {
  const first = proposedRow(item, 'Phone', {value: '', key: 'phone', from: 'x', source: 'empty'});
  const box = first.querySelector('.ss-ask-input'); box.value = '+41 79 1'; box.dispatch('input');
  assert.equal(proposedRow(item, 'Phone', {value: '', key: 'phone', from: 'x', source: 'empty'}).querySelector('.ss-ask-input').value, '+41 79 1');
});

test('rowPicks: start from the fallback until the person picks; forget returns to it', () => {
  const picks = rowPicks();
  assert.equal(picks.start('k', 'a'), 'a');
  picks.note('k', 'b'); assert.equal(picks.start('k', 'a'), 'b');
  picks.forget('k'); assert.equal(picks.start('k', 'a'), 'a');
});

test('Use and Open in form return when a later report says the answer disappeared', async () => {
  const job = {id: 'cleared'};
  const row = proposedRow(job, label, {...proposal, value: '2 months'});
  useOf(row).click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(proposedRow(job, label, proposal).classList.contains('is-done'), true);
  reviewStates.set(job.id, {pending: [label], seenAt: Date.now()});   // clock: relative — stamped as onReview does, after the press need-proposal.js stamps from the same clock
  const reopened = proposedRow(job, label, proposal);
  assert.equal(reopened.querySelector('select').disabled, false);
  assert.equal(useOf(reopened)?.disabled, false);
  assert.ok(reopened.querySelectorAll('button').some(button => button.getAttribute('aria-label') === 'Open in form'));
});

test('a clearing report that arrives while Use is being saved still reopens the row', async () => {
  const job = {id: 'cleared-during-save'};
  let resolve;
  nextFill = new Promise(done => { resolve = done; });
  try {
    const row = proposedRow(job, label, {...proposal, value: '2 months'});
    useOf(row).click();
    reviewStates.set(job.id, {pending: [label], seenAt: Date.now()});   // clock: relative — stamped as onReview does, after the press need-proposal.js stamps from the same clock
    resolve({ok: true});
    await new Promise(done => setImmediate(done));
    assert.equal(useOf(proposedRow(job, label, proposal))?.disabled, false);
  } finally { nextFill = null; }
});

test('A216: Use at a site\'s check says the answer is kept, never that it failed, and the box stays open to change it', async () => {
  const held = {id: 's2', background: {manualOverride: true, reason: 'captcha_runtime'}}, asked = {value: '', from: 'x', source: 'empty'};
  nextFill = {ok: true, afterCheck: true};
  const row = proposedRow(held, 'Location', asked), box = row.querySelector('.ss-ask-input');
  box.value = 'Geneva'; box.dispatch('input');
  useOf(row).click();
  await new Promise(resolve => setImmediate(resolve));
  nextFill = undefined;
  const text = node => `${node.textContent || ''} ${(node.childNodes || node.children || []).map(text).join(' ')}`;
  const kept = proposedRow(held, 'Location', asked);
  assert.match(text(kept), /Kept\. It goes into the form once you have done the check\./);
  assert.equal(kept.querySelector('.ss-ask-input').value, 'Geneva');
  assert.ok(!kept.querySelector('.ss-ask-input').disabled && useOf(kept));
  assert.doesNotMatch(text(proposedRow({...held, background: {manualOverride: false, reason: ''}}, 'Location', asked)), /Kept\./, 'the check is done: an ordinary question again if the form still asks it');
});
