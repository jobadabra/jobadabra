// Guard: privacy — without it a form's question, or an application in another state than the computer shows, could reach the phone (renderer/phone-view.js applicationRows). Every name is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applicationRows} from '../../../renderer/phone-view.js';

const rules = {stageOf: item => item.is, stepAt: (item, stage) => (stage === 'needs' ? ['AnswerNamed', {question: 'Expected salary'}] : stage === 'ready' ? ['ReviewSend', {}] : null), sectionOf: () => 'answer', buttonOf: ([name]) => (name === 'ReviewSend' ? 'Review and send' : 'Answer')};
test('each application is there once, in the state the window shows, with the step and never the question', () => {
  const rows = applicationRows({...rules, jobs: [{url: 'u1', title: 'Clerk', company: 'Practice Co', location: 'Bern', fit: 80}],
    sessions: [{id: 's1', url: 'u1', is: 'needs'}, {id: 's2', url: 'u2', is: 'ready', title: 'Cook', company: 'Sample Ltd'}, {id: 's3', url: 'u3', is: 'filling'}, {id: 's4', url: 'u4', is: 'sent'}],
    waiting: [{code: 'c5', step: ['AnswerNamed', {question: 'Notice period'}], title: 'Driver', company: 'Example AG'}], sent: [{code: 'c4', title: 'Baker', company: 'Demo SA', applied_on: '2026-12-23'}]});
  assert.deepEqual(rows.map(row => [row.id, row.stage, row.section, row.line]), [['s1', 'needs', 'answer', 'Answer'], ['s2', 'ready', '', 'Review and send'], ['s3', 'filling', '', ''], ['c5', 'needs', 'answer', 'Answer'], ['c4', 'sent', '', '']]);
  assert.deepEqual([rows[0].title, rows[0].company, rows[0].fit, rows[4].sentAt], ['Clerk', 'Practice Co', 80, '2026-12-23']);
  assert.ok(!/salary|Notice/.test(JSON.stringify(rows)));
});
test('a row shows the job\'s score as it is now, not the one the form was started with', () => {
  const [row] = applicationRows({...rules, jobs: [{url: 'u1', title: 'Clerk', company: 'Practice Co', fit: 92}], sessions: [{id: 's1', url: 'u1', is: 'needs', fit: 84}]});
  assert.equal(row.fit, 92);
  assert.equal(applicationRows({...rules, sessions: [{id: 's2', url: 'u2', is: 'needs', fit: 84}]})[0].fit, 84);   // a job no longer listed keeps the form's own
});
test('a row that waits for answers carries how many, and no other row does', () => {
  const rows = applicationRows({...rules, workOf: () => 3, sessions: [{id: 's1', url: 'u1', is: 'needs'}, {id: 's2', url: 'u2', is: 'ready'}]});
  assert.deepEqual(rows.map(row => row.count), [3, undefined]);
});
