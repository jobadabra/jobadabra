// Draws the Applying list and drawer actions for a fictional attempt whose receipt is unknown.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const document = globalThis.document;
const {paintNeeds} = await import('../../../renderer/pages/needs-list.js');
const {nextStep} = await import('../../../renderer/next-step.js');
const {sentDay, sentQuestion} = await import('../../../renderer/pages/session-sent-question.js');
const {liveCard, liveButtons} = await import('../../../renderer/live-card.js');

const item = {id: 'unsure', title: 'Engineer', company: 'Northwind', startedAt: '2026-12-15T09:00:00Z', background: {
  submittedAt: Date.parse('2026-12-15T09:00:00Z'), state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 'reserved-1',
}};
const mount = id => { const node = document.createElement('div'); node.id = id; document.body.append(node); return node; };

test('Needs you asks about every uncertain application first in Check or restart, each row with its own one button', () => {
  const box = mount('ap-needs-sections'), pressed = [];
  const second = {...item, id: 'cloud', title: 'Analyst', background: {...item.background, attempt: 'reserved-2', cloudAt: 1}};
  const row = entry => ({key: entry.id, step: nextStep(entry), fit: 70, title: entry.title, company: entry.company, press: step => pressed.push([entry.id, step[0]])});
  const stopped = {id: 'stopped', title: 'Operator', company: 'Contoso', background: {state: 'needs_user_handoff', reason: 'stopped', kept: true}};
  paintNeeds(box, [{...row(stopped), fit: 99}, row(item), row(second)]);
  assert.deepEqual([...box.querySelectorAll('section')].map(each => each.dataset.section), ['restart']);
  assert.doesNotMatch(box.textContent, /no session|mark all|not sent|yes, applied/i);
  const buttons = [...box.querySelectorAll('button')];
  assert.deepEqual(buttons.map(button => button.textContent), ['Verify outcome', 'Verify outcome', 'Continue']);
  buttons[1].click();
  assert.deepEqual(pressed, [['cloud', 'ConfirmSent']]);
});

test('the drawer keeps verification when a page is gone and records only an individual confirmed outcome', async () => {
  const card = liveCard(item.background, null, {closed: true});
  assert.equal(card.kind, 'unsure');
  assert.match(card.note, /confirmation email or the employer’s application portal/);
  assert.deepEqual(liveButtons(card), {row: ['unsure'], menu: []});
  const actions = mount('ss-actions'), recorded = [];
  actions.append(sentDay(item), ...sentQuestion({
    sent: date => recorded.push(['sent', date]),
    notSent: () => recorded.push(['not sent']),
    again: () => assert.fail('verification must never offer retry'),
  }));
  assert.deepEqual([...actions.querySelectorAll('button')].map(button => button.textContent), ['Confirmed sent', 'Confirmed not sent']);
  assert.equal(actions.querySelector('.primary'), null);
  assert.deepEqual(recorded, []);
  const [sent, notSent] = actions.querySelectorAll('button');
  const input = actions.querySelector('input');
  assert.equal(input.getAttribute('value'), null, 'no sent date inferred from the attempt');
  assert.equal(input.parentNode.hidden, true, 'ask for a sent date only after confirmation');
  assert.match(actions.textContent, /Attempted 2026-12-15/);
  assert.doesNotMatch(actions.textContent, /\{date\}/);
  sent.click();
  assert.deepEqual(recorded, [], 'confirmation alone records no date or Sent status');
  assert.equal(input.parentNode.hidden, false);
  let invalid = 0;
  input.reportValidity = () => invalid++;
  sent.click();
  assert.equal(invalid, 1);
  assert.deepEqual(recorded, []);
  input.value = '2026-12-16';
  await sent.listeners.click[0]({});
  notSent.click();
  assert.deepEqual(recorded, [['sent', '2026-12-16'], ['not sent']]);
});
