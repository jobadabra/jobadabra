// Guards the same local page observation used by the Needs you row and its existing next step.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nextStep, lineOf} from '../../../renderer/next-step.js';
import {sessionRowState} from '../../../renderer/needs-row-state.js';
import {askHeldPages, heldPageOpen, pageClosed} from '../../../renderer/pages/held-pages.js';

test('a local form can be confirmed open without a recorded automation mode', () => {
  assert.equal(sessionRowState({kind: 'form'}, {page: true}).context, 'Mode unknown · Live page');
});

test('a local handoff only reads as live after confirmation, then says when the page closes', async t => {
  const item = {id: 'synthetic-check', background: {state: 'needs_user_handoff', mode: 'fill', reason: 'captcha_runtime'}}; // words-ok: fixture's own reason id
  const state = () => sessionRowState(item, {page: heldPageOpen(item)});
  let open = null, redraws = 0, at = 15000;
  globalThis.window = {pilot: {livePage: async () => ({open})}};
  t.after(() => { delete globalThis.window; });
  const read = () => askHeldPages([item], () => { redraws++; }, () => at);

  await read();
  assert.equal(state().context, 'Background automation · Page status unknown');
  assert.equal(redraws, 0);
  open = true;
  at += 15000;
  await read();
  assert.equal(state().context, 'Background automation · Live page');
  assert.equal(state().last, 'Last step: Reached a human check');
  assert.equal(redraws, 1);
  open = false;
  at += 15000;
  await read();
  assert.equal(state().context, 'Background automation · Page closed');
  assert.equal(lineOf(nextStep(item, {closed: pageClosed(item)})), 'Nothing was kept, so it starts from an empty form');
  assert.equal(redraws, 2);
});
