// Guard: safety — a page that must not be sent (a missing answer, a consent, the site's error, a robot check, a dialog, a middle step) never passes the automatic send's proof on the form judge's recorded answer.
// Why (13 Dec 2026, owner: "Yes, build it", the 0.9 gate stays): the judge was told what its confidence means so finished forms pass 0.9; the same change must never carry an unfinished one over it.
// The recorded answers are the real model's (e2e/ladder-fixtures, the judge's questions); the proof is the product's own (lib/submit-proof.js), given every other check as passed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadFixtures} from '../../../e2e/lib/ladder-fixtures.mjs';
import {judgeForm} from '../../../lib/form-judge.js';
import {proofOk} from '../../../lib/submit-proof.js';

const recorded = answer => ({messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify(answer)}], stop_reason: 'end_turn'})}});
const sends = async fixture => {
  const judged = await judgeForm(recorded(fixture.answer), fixture.sketch);
  return judged.botCheck === false && proofOk({...judged, requiredComplete: true, pageCurrent: true, safe: judged.confidence >= 0.9, signature: 'page'});   // the gate's own 0.9: lib/background-apply-controller.js, ready-fill/auto-commands.mjs
};
const pages = loadFixtures().filter(fixture => fixture.answer && (fixture.question === 'form_ready' || fixture.question === 'form_step' && fixture.expect.outcome === 'middle'));
const bad = pages.filter(fixture => fixture.question === 'form_step' || fixture.expect.outcome !== 'ready');

test('no page that must not be sent passes the send proof', async () => {
  assert.ok(bad.length >= 12, `${bad.length} pages that must not be sent: a fixture was removed`);
  for (const fixture of bad) assert.equal(await sends(fixture), false, `${fixture.id}: the judge's recorded answer would let it be sent`);
});

test('the proof is really asked: a finished page with a sure answer passes it', async () => {
  const good = pages.filter(fixture => fixture.question === 'form_ready' && fixture.expect.outcome === 'ready');
  assert.ok((await Promise.all(good.map(sends))).some(Boolean), 'no finished page passes: the check above would prove nothing');
});

// Why (13 Dec 2026, Gitar on #4673): only a check the sketch shows as not passed yet is pinned. A reCAPTCHA frame alone is not one (its invisible kind asks nothing), and the judge's bot_check for it
// is a coin flip with or without the confidence wording (7 of 20 asks before it, 6 of 17 after, on step-pool-greenhouse-nice).
test('a robot box that is not ticked is always said as a robot check', async () => {
  const boxes = pages.filter(fixture => fixture.question === 'form_ready' && /robot/.test(fixture.id) && fixture.expect.outcome === 'needs_person');
  assert.ok(boxes.length >= 2, 'a robot check fixture was removed');
  for (const fixture of boxes) assert.equal(fixture.answer.bot_check, true, `${fixture.id}: the recorded answer misses the robot check`);
});

test('ready with a required question absent from the sketch cannot pass the send proof', async () => {
  const sketch = {controls: [{type: 'text', label: 'Name', required: true, state: 'filled'}], buttons: ['Send']};
  const answer = {answer: 'ready', step: 'final', submit_control: 'Send', confidence: 0.99, bot_check: false};
  assert.equal(await sends({answer, sketch}), true);
  assert.equal(await sends({answer: {...answer, needs: 'Citizenship'}, sketch}), false);
  assert.equal(await sends({answer: {...answer, blocked_kind: 'error'}, sketch}), false);
});
