// A Send in the person's own Chrome that nothing confirmed is asked about like a hidden form's: one row step, one count, one wording (one owner per application, 4/4).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const {chromeAskIn, chromeSend, runOf} = await import('../../../renderer/ready-groups.js');
const {pipelineStage, turnAction} = await import('../../../renderer/pipeline-stage.js');
const {nextStep} = await import('../../../renderer/next-step.js');
const {nowOf, unsureOf} = await import('../../../renderer/pages/applying-page.js');
const {drawerStatus} = await import('../../../renderer/drawer-status.js');
const {sessionCard} = await import('../../../renderer/live-card.js');

const MINUTE = 60_000, item = (ago, extra = {}) => ({id: 'c', kind: 'form', url: 'https://jobs.example/c', title: 'Role', company: 'Co', status: 'done', background: null, sentAt: ago === null ? 0 : Date.now() - ago, ...extra});

test('the question waits a minute for the site\'s own confirmation, and is gone once anything settled it', () => {
  const at = 1_000_000, sent = {background: null, sentAt: at};
  assert.equal(chromeSend(sent, at + MINUTE - 1), null);
  assert.equal(chromeAskIn(sent, at + 20_000), 40_000);
  assert.equal(chromeSend(sent, at + MINUTE).submittedAt, at);
  assert.equal(chromeAskIn(sent, at + 2 * MINUTE), 0);
  for (const over of [{...sent, sentAt: 0}, {...sent, outcome: 'submitted'}, {...sent, background: {state: 'filling'}}]) assert.deepEqual([chromeSend(over, at + MINUTE), chromeAskIn(over, at)], [null, 0]);
});

test('its row asks to confirm the Send, also when the tab is closed: never "Reopen the form", which would send twice', () => {
  const asked = item(2 * MINUTE);
  assert.deepEqual([turnAction(asked, {gone: true})[0], nextStep(asked, {gone: true})[0], pipelineStage(asked)], ['ConfirmSent', 'ConfirmSent', 'needs']);
  assert.deepEqual([unsureOf([asked]).length, nowOf([asked]).length], [1, 0], 'counted once');
  const open = item(null);
  assert.equal(turnAction(open, {gone: true})[0], 'ReopenForm', 'nothing sent: as before');
  assert.deepEqual([unsureOf([open]).length, nowOf([open]).length], [0, 1]);
});

test('its drawer says what a hidden form\'s says after the same Send', () => {
  const asked = item(2 * MINUTE), run = runOf(asked), said = background => { const {kind, title, text} = drawerStatus({background, card: sessionCard({...asked, background})}); return {kind, title, text}; };
  assert.equal(said(run).kind, 'unknown');
  assert.deepEqual(said(run), said({mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: asked.sentAt, session: 'c'}));
});
