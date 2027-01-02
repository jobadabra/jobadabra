// Guard: release — without it a beta can again queue apply's slices behind the 5 macOS jobs, or wait for a unit leg (owner, 3 Jan 2027: about 15 minutes a beta).
import assert from 'node:assert/strict';
import test from 'node:test';
import {runnerOf} from '../../lib/plan.mjs';
import {withUnitLeg} from '../../lib/unit-leg.mjs';
import * as apply from '../../suites/apply.mjs';

test('a beta runs apply on Linux and has no unit leg; the nightly keeps both on the Mac, the unit leg holding nothing', () => {
  assert.equal(runnerOf(apply, {beta: true}), 'ubuntu-24.04');
  assert.equal(runnerOf(apply), 'macos-latest');
  const matrix = {include: []};
  for (const lane of ['Mac', 'Windows']) assert.deepEqual(withUnitLeg(matrix, lane, {GATE_UNIT: '1', GATE_KIND: 'beta'}), matrix);
  const [unit] = withUnitLeg(matrix, 'Mac', {GATE_UNIT: '1', GATE_KIND: 'nightly'}).include;
  assert.equal(unit.tolerant, true);
});
