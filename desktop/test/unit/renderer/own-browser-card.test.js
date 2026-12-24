// The drawer's card of a job at a check moving to Jobadabra's own browser (renderer/own-browser-card.js): the owner's approved words for each state (24 Dec 2026), the check on the own copy's live page.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {t} from '../../../i18n/index.js';
import {ownBrowserCard} from '../../../renderer/own-browser-card.js';
import '../../../i18n/screens-helpers.js';

test('each state of the move has its words; only the shown copy takes the person\'s hands', () => {
  assert.equal(ownBrowserCard({}), null, 'not moving: today\'s card');
  assert.equal(ownBrowserCard({ownBrowser: 'shown', submittedAt: 5}), null, 'a press settles it');
  const shown = ownBrowserCard({ownBrowser: 'shown'});
  assert.deepEqual([shown.kind, shown.live, shown.input, shown.note], ['check', true, true, t('helperFlow.solveBotYourself')]);
  assert.match(ownBrowserCard({ownBrowser: 'moving'}).note, /^Moving this form to Jobadabra's own browser, where site checks can pass\. Your answers go with it\.$/);
  assert.match(ownBrowserCard({ownBrowser: 'waiting'}).note, /^Waiting for a free place: 3 forms with a check are open\. This one moves as soon as one of them is sent or cancelled\.$/);
  const refused = ownBrowserCard({ownBrowser: 'refused'});
  assert.match(refused.note, /^The site's check refused Jobadabra's browser too\. The form is still filled: open it in Chrome, solve the check there and press Submit\.$/);
  assert.equal(refused.live, false, 'its copy is closed: no page here');
  for (const state of ['moving', 'waiting', 'less']) assert.equal(ownBrowserCard({ownBrowser: state}).input, false, `${state}: the person's hands go to no copy`);
});

test('the row still asks to solve the check once the job is in Jobadabra\'s own browser', async () => {
  const {nextStep} = await import('../../../renderer/next-step.js');
  const item = background => ({id: 's', kind: 'form', url: 'https://jobs.example/apply', background: {mode: 'fill', manualOverride: true, readyAt: 1, ...background}});
  assert.equal(nextStep(item({state: 'needs_user_handoff', reason: 'opened_in_window', ownBrowser: 'shown'}))[0], 'SolveCheck');
  assert.equal(nextStep(item({state: 'manual_submit_required', reason: 'captcha_runtime', ownBrowser: 'moving'}))[0], 'SolveCheck');
});
