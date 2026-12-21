// A129 (0.9.87, live): the Stop that appears where Continue was must not take the second click of a double click.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {noteContinue, stopHeldFor} from '../../../renderer/stop-guard.js';

test('a Stop right after Continue is held back, then pressable; another session is not held', () => {
  noteContinue('a', 1000);
  assert.equal(stopHeldFor('a', 1200), 1300);
  assert.equal(stopHeldFor('b', 1200), 0);
  assert.equal(stopHeldFor('a', 2600), 0);
  assert.equal(stopHeldFor('a', 2601), 0, 'gone once it passed');
});
