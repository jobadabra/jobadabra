// Draws the Applying list and drawer actions for a fictional attempt whose receipt is unknown.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const document = globalThis.document;
const {init, paintApplying} = await import('../../../renderer/pages/applying-page.js');
const {sentQuestion} = await import('../../../renderer/pages/session-sent-question.js');
const {liveCard, liveButtons} = await import('../../../renderer/live-card.js');
const {shared} = await import('../../../renderer/pages/shared.js');

const item = {id: 'unsure', title: 'Engineer', company: 'Northwind', startedAt: '2026-12-15T09:00:00Z', background: {
  state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 'reserved-1',
}};
const mount = id => { const node = document.createElement('div'); node.id = id; document.body.append(node); return node; };

test('Needs you sends every uncertain row to its own verification drawer with no marking or reset controls', () => {
  for (const id of ['ss-drawer-close', 'ss-drawer-backdrop', 'ss-empty-applied', 'pl-filling-count', 'pl-needs-count', 'pl-sent-count', 'ap-count', 'ss-grid', 'ss-empty', 'ap-now', 'ap-needs', 'ap-needs-jobs', 'ap-sent', 'ap-stage-empty']) mount(id);
  const box = mount('ap-unsure'), opened = [];
  init({open: entry => opened.push(entry)});
  shared.applyingStage = 'needs';
  const second = {...item, id: 'cloud', title: 'Analyst', background: {...item.background, attempt: 'reserved-2', cloudAt: 1}};
  paintApplying([item, second], {titleOf: each => each.title, companyOf: each => each.company, stageOf: () => 'needs'});
  assert.match(box.textContent, /No confirmation/);
  assert.doesNotMatch(box.textContent, /no session|mark all|not sent|yes, applied/i);
  const buttons = [...box.querySelectorAll('button')];
  assert.deepEqual(buttons.map(button => button.textContent), ['Verify outcome', 'Verify outcome']);
  buttons[1].click();
  assert.deepEqual(opened, [second]);
});

test('the drawer keeps verification when a page is gone and records only an individual confirmed outcome', () => {
  const card = liveCard(item.background, null, {closed: true});
  assert.equal(card.kind, 'unsure');
  assert.match(card.note, /confirmation email or the employer’s application portal/);
  assert.deepEqual(liveButtons(card), {row: ['unsure'], menu: []});
  const actions = mount('ss-actions'), recorded = [];
  actions.append(...sentQuestion(item, {
    sent: date => recorded.push(['sent', date]),
    notSent: () => recorded.push(['not sent']),
    again: () => assert.fail('verification must never offer retry'),
  }));
  assert.deepEqual([...actions.querySelectorAll('button')].map(button => button.textContent), ['Confirmed sent', 'Confirmed not sent']);
  assert.equal(actions.querySelector('.primary'), null);
  assert.deepEqual(recorded, []);
  const [sent, notSent] = actions.querySelectorAll('button');
  const input = actions.querySelector('input');
  input.value = '2026-12-16';
  sent.click();
  notSent.click();
  assert.deepEqual(recorded, [['sent', '2026-12-16'], ['not sent']]);
});
