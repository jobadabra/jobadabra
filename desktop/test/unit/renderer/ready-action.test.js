// Ready to send row buttons stay disabled with the shared spinner while they run, also when the tab redraws, then restore and say why a failure failed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readyPress} from '../../../renderer/ready-action.js';

// The spinner is drawn only for aria-busy="true" (components.css button[aria-busy="true"]): `busy` is true only for that exact value.
const button = () => ({disabled: false, textContent: 'Answer', attrs: new Map(), get busy() { return this.attrs.get('aria-busy') === 'true'; },
  setAttribute(name, value) { this.attrs.set(name, String(value)); }, removeAttribute(name) { this.attrs.delete(name); }, toggleAttribute(name, on) { if (on) this.attrs.set(name, ''); else this.attrs.delete(name); }});

test('a pending action disables its button with the spinner, keeps it busy on the button a redraw puts on screen, then restores it', async () => {
  let finish;
  const press = readyPress('test:answer:1', () => new Promise(resolve => { finish = resolve; }));
  const first = button();
  press.made(first);
  const run = press.run();
  assert.equal(first.disabled, true);
  assert.equal(first.busy, true);
  const redrawn = button();
  press.made(redrawn);   // the tab drew its rows again while the action ran
  assert.equal(redrawn.disabled, true, 'the new button on screen is still busy');
  assert.equal(redrawn.busy, true);
  finish({ok: true});
  assert.deepEqual(await run, {ok: true});
  assert.equal(redrawn.disabled, false);
  assert.equal(redrawn.busy, false);
});

test('a failed action restores its button and says the actual reason once', async () => {
  const failures = [];
  const press = readyPress('test:apply:2', async () => { throw new Error('Chrome did not open'); }, reason => failures.push(reason));
  const node = button();
  press.made(node);
  assert.deepEqual(await press.run(), {ok: false, error: 'Chrome did not open'});
  assert.deepEqual(failures, ['Chrome did not open']);
  assert.equal(node.disabled, false);
  assert.equal(node.busy, false);
});

test('an {ok: false} answer is a failure too, with its own words or the fallback', async () => {
  const failures = [];
  const press = readyPress('test:form:3', async () => ({ok: false}), reason => failures.push(reason), 'Try again');
  press.made(button());
  assert.deepEqual(await press.run(), {ok: false, error: 'Try again'});
  assert.deepEqual(failures, ['Try again']);
});
