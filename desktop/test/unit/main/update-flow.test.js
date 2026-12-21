// An app update is one flow: from the press to the quit that puts the new version in place (a handoff), then ok or still-old at the next start; each failure says why with a fixed word (lib/update-flow.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {installedAtStart, trackUpdate, updateReason} from '../../../lib/update-flow.js';

function rig() {
  const sent = [], files = new Map();
  startFlowHealth({storage: {readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text)}, version: '0.9.90', record: (kind, fields) => sent.push([kind, fields]), track: () => {}, enabled: () => true});
  return sent;
}
const ends = sent => sent.filter(([, fields]) => fields.act === 'end').map(([, {flow, route, outcome, reason, step}]) => ({flow, route, outcome, reason: reason || undefined, step}));

test('what an install error is, in a fixed word', () => {
  const cases = [[Object.assign(new Error('x'), {why: 'lost'}), 'terminated'], [Object.assign(new Error('x'), {code: 'ENOSPC'}), 'no-space'], [Object.assign(new Error('fetch failed'), {cause: {code: 'ENOTFOUND'}}), 'offline'],
    [Object.assign(new Error('x'), {code: 'ETIMEDOUT'}), 'timeout'], [new Error('The signature is not valid'), 'signature'], [new Error('The download has no app in it'), 'no-installer'], [new Error('GitHub answered 500'), 'failed'], [null, 'failed']];
  for (const [error, reason] of cases) assert.equal(updateReason(error), reason, String(error?.message));
});

test('a failed download is one failed end at its step, with its reason; the quit that installs is a handoff, never a failure', () => {
  const sent = rig(), failing = trackUpdate('mac');
  failing.say('download');
  failing.failed(Object.assign(new Error('x'), {why: 'lost'}));
  const installing = trackUpdate('windows');
  for (const key of ['download', 'unpack', 'ready', 'restart']) installing.say(key);
  installing.quitting();
  assert.deepEqual(ends(sent), [{flow: 'update', route: 'mac', outcome: 'failed', reason: 'terminated', step: 'download'}, {flow: 'update', route: 'windows', outcome: 'handoff', reason: undefined, step: 'restart'}]);
  startFlowHealth(null);
});

test('at the next start the new version running is ok, the old one still running is still-old', () => {
  const sent = rig();
  installedAtStart({to: '0.9.91', from: '0.9.90'}, '0.9.91');
  installedAtStart({to: '0.9.91', from: '0.9.90'}, '0.9.90');
  assert.deepEqual(ends(sent).map(({outcome, reason}) => [outcome, reason]), [['ok', 'installed'], ['failed', 'still-old']]);
  startFlowHealth(null);
});

test('every reason it can say is one the flow lists', async () => {
  const {FLOWS} = await import('../../../lib/flow-health.js');
  for (const reason of ['terminated', 'no-space', 'offline', 'timeout', 'signature', 'no-installer', 'still-old']) assert.ok(FLOWS.update.reasons.includes(reason), reason);
});
