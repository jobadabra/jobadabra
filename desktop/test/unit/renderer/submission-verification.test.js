// Draws the Applying list and drawer actions for a fictional attempt whose receipt is unknown.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const document = globalThis.document;
const {paintNeeds} = await import('../../../renderer/pages/needs-list.js');
const {nextStep} = await import('../../../renderer/next-step.js');
const {sentDay, sentQuestion, submissionPortal} = await import('../../../renderer/pages/session-sent-question.js');
const {liveCard, liveButtons} = await import('../../../renderer/live-card.js');

const item = {id: 'unsure', title: 'Engineer', company: 'Northwind', startedAt: '2026-12-15T09:00:00Z', background: {
  submittedAt: Date.parse('2026-12-16T09:00:00Z'), state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 'reserved-1',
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
  assert.deepEqual(buttons.map(button => button.textContent), ['Check submission', 'Check submission', 'Continue']);
  buttons[1].click();
  assert.deepEqual(pressed, [['cloud', 'ConfirmSent']]);
});

test('the drawer keeps verification when a page is gone and records only an individual confirmed outcome', async () => {
  const card = liveCard(item.background, null, {closed: true});
  assert.equal(card.kind, 'unsure');
  assert.match(card.note, /confirmation email.*application history/);
  assert.equal(card.title, 'Submission not confirmed');
  assert.deepEqual(liveButtons(card), {row: ['unsure'], menu: []});
  const actions = mount('ss-actions'), recorded = [];
  actions.append(sentDay(item), ...sentQuestion(item.id, {
    sent: date => recorded.push(['sent', date]),
    notSent: () => recorded.push(['not sent']),
    again: () => assert.fail('verification must never offer retry'),
  }));
  assert.deepEqual([...actions.querySelectorAll('button')].map(button => button.textContent), ['Yes, it was sent', 'No, it wasn’t']);
  assert.equal(actions.querySelector('.primary'), null);
  assert.deepEqual(recorded, []);
  const [sent, notSent] = actions.querySelectorAll('button');
  const input = actions.querySelector('input');
  assert.equal(input.getAttribute('value'), '2026-12-15');
  assert.match(card.meta, /Send pressed.*(?:Dec 16|16 Dec)/);
  assert.equal(card.live, false);
  assert.equal(card.submit, null);
  input.value = '2026-12-16';
  assert.equal(input.parentNode.hidden, true, 'the day is asked only after Yes');
  sent.click();
  assert.equal(input.parentNode.hidden, false);
  assert.deepEqual(recorded, []);
  sent.click();
  notSent.click();   // the same instant: one write at a time per application, so two clicks never record two outcomes
  assert.deepEqual(recorded, [['sent', '2026-12-16']]);
  await new Promise(resolve => setTimeout(resolve, 0));
  notSent.click();
  assert.deepEqual(recorded, [['sent', '2026-12-16'], ['not sent']]);
});

test('an employer link requires an actual secure address observed on the application form', () => {
  const url = 'https://careers.example.test/my-applications';
  assert.equal(submissionPortal({url, total: 1}), url);
  assert.equal(submissionPortal({url, total: 1, page: 'posting'}), '');
  assert.equal(submissionPortal({url: 'https://user:password@careers.example.test', total: 1}), '');
  assert.equal(submissionPortal(), '');
});
