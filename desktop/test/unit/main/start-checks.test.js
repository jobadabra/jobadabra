// After a restart each kept form opens as soon as it was looked at; one still being looked at is never handed out.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createStartChecks} from '../../../lib/start-checks.js';

test('a poll goes on with the forms already looked at; the slow one stays pending and is asked once', async () => {
  let done; const asked = [];
  const checks = createStartChecks({patience: 5, check: ({id}) => { asked.push(id); return id === 'slow' ? new Promise(go => { done = go; }) : null; }});
  const items = [{id: 'quick'}, {id: 'slow'}], sweep = checks.all(items);
  await checks.some(items);
  assert.deepEqual([checks.pending('quick'), checks.pending('slow')], [false, true]);
  await checks.some([{id: 'slow'}]);
  assert.deepEqual(asked, ['quick', 'slow'], 'one look per form, shared by the sweep and the polls');
  done({state: 'needs_user_handoff'});
  assert.deepEqual(await sweep, [null, {state: 'needs_user_handoff'}]);
  assert.equal(checks.pending('slow'), false);
});

test('the forms that do not come back are looked at after the others, and are pending until then', async () => {
  const asked = [], waiting = new Map();
  const checks = createStartChecks({patience: 5, check: ({id}) => { asked.push(id); return new Promise((go, fail) => { waiting.set(id, {go, fail}); }); }});
  const sweep = checks.all([{id: 'done-1', over: true}, {id: 'back-1'}, {id: 'back-2'}], {later: item => !!item.over});
  await checks.some([{id: 'back-1'}]);
  assert.deepEqual([asked, checks.pending('done-1')], [['back-1', 'back-2'], true], 'never handed out before its own look');
  waiting.get('back-1').go('one'); waiting.get('back-2').fail(new Error('no answer'));
  await assert.rejects(sweep);
  await checks.some([{id: 'done-1'}]);
  assert.deepEqual(asked, ['back-1', 'back-2', 'done-1'], 'a failed look of another form does not leave it out');
});

test('a look that fails is over too, so the next one asks again', async () => {
  let tries = 0;
  const checks = createStartChecks({check: async () => { if (!tries++) throw new Error('no answer'); return null; }});
  await assert.rejects(checks.all([{id: 'a'}]));
  assert.equal(checks.pending('a'), false);
  assert.deepEqual(await checks.all([{id: 'a'}]), [null]);
});
