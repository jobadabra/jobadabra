// The sidebar's Restart to get N fixes after its press (renderer/build-restart.js): a declined restart puts the button back as it was, with no error.
// Owner's screenshot, 18 Dec 2026 (via coordinator 27): Keep working at the quit guard left it greyed on "Restarting…" for good.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {restartOutcome} from '../../../renderer/build-restart.js';

test('a restart declined at the quit guard puts the button back, pressable, with no error', () => {
  assert.equal(restartOutcome({ok: false, cancelled: true}), 'back');
  assert.equal(restartOutcome({ok: true}), 'leaving', 'the app quits: nothing to put back');
  assert.equal(restartOutcome({ok: false, text: 'no'}), 'failed');
  assert.equal(restartOutcome(null), 'failed');
});
