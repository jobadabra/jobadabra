// Guard: safety — after a move, an automatic send that does not ask sendHold() could send a job that was already sent on Notion's side or dismissed on the iPhone (lib/notion-sent-look.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {rig} from '../../cloud-runs-rig.js';

const LIB = new URL('../../../lib/', import.meta.url);
// The calls that make an application go out: our servers' Submit (hand-over, scheduled run) and the state a press is made in.
const SENDS = /\bsite\.(autoSend|autoRun|runSend)\(|state: 'submitting'/;
const ASKS = ['background-apply-store.js', 'cloud-auto.js', 'cloud-runs.js'];
// The person's own Send; its automatic part (autoPermit) is reached only through reserve() in background-apply-store.js, which asks first.
const THROUGH_THE_PERMIT = ['background-person-press.js'];

test('every module that sends automatically asks the one hold', () => {
  const read = name => fs.readFileSync(new URL(name, LIB), 'utf8');
  const senders = fs.readdirSync(LIB, {recursive: true}).filter(name => name.endsWith('.js') && name !== 'ready-site.js' && SENDS.test(read(name))).sort();
  assert.deepEqual(senders, [...ASKS, ...THROUGH_THE_PERMIT].sort(), 'a new way to send: make it ask sendHold(), then list it here');
  for (const name of ASKS) assert.match(read(name), /\b(sendHold|heldUntil)\(storage/, name);
});

test('a scheduled run is not handed to our servers while the hold stands', async () => {
  const held = rig({settings: {serverMove: {state: 'commit', to: 'server'}}}), free = rig();
  assert.equal(await held.runs.leave('the Mac sleeps'), 0);
  assert.equal(held.site.posts.length, 0);
  await free.runs.leave('the Mac sleeps');
  assert.ok(free.site.posts.length > 0, 'the same rig does send without a hold');
});
