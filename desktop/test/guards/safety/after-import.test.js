// Guard: safety — an imported backup never sends an application by itself: the switches go off in the copy before it takes the data folder's place, and a confirmation given before the import no longer counts (lib/after-import.js).
// Owner, 30 Dec 2026 ("I approve"): "Automatic applying comes back off, after a restore and after an imported backup". The whole way, with a real backup and the real store: test/journeys-after-import.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importedSettings, sinceImport} from '../../../lib/after-import.js';

const at = new Date('2026-12-30T10:00:00Z'), before = '2026-12-29T10:00:00Z', after = '2026-12-30T10:05:00Z';

test('both switches go off and the list remembers which were on; the rest of the settings stay', () => {
  const next = importedSettings({theme: 'dark', schedule: {search: 6, apply: 1}, apply: {mode: 'auto', answers: 'ai', autoConfirmedAt: before, linkedinConfirmedAt: before, auto: {waitMin: 5}}}, at);
  assert.deepEqual(next, {theme: 'dark', schedule: {search: 6, apply: 0}, importedAt: at.toISOString(), afterImport: {mode: true, times: true},
    apply: {mode: 'fill', answers: 'ai', autoConfirmedAt: '', linkedinConfirmedAt: '', auto: {waitMin: 5}}});
});
test('nothing was on: nothing is changed or listed; another mode stays as chosen', () => {
  assert.deepEqual(importedSettings({apply: {mode: 'check'}}, at), {apply: {mode: 'check'}, importedAt: at.toISOString(), afterImport: {mode: false, times: false}});
});
test('a second import of a backup that held an older import starts over', () => {
  const next = importedSettings({importedAt: before, afterImport: {mode: true, times: true}}, at);
  assert.deepEqual([next.importedAt, next.afterImport], [at.toISOString(), {mode: false, times: false}]);
});

const queued = {state: 'queued', mode: 'auto', chosenAt: before, autoConfirmedAt: before, linkedinConfirmedAt: before};
test('a queued job confirmed before the import, or at a time that cannot be read, is filled for the person', () => {
  for (const stamp of [before, at.toISOString(), 'unreadable']) {
    const state = sinceImport({...queued, autoConfirmedAt: stamp}, {importedAt: at.toISOString()});
    assert.deepEqual([state.mode, state.autoConfirmedAt, state.linkedinConfirmedAt], ['fill', '', ''], stamp);
  }
});
test('left as it is: confirmed since the import, no import at all, a form that only fills, one our server holds, none', () => {
  const imported = {importedAt: at.toISOString()}, fresh = {...queued, autoConfirmedAt: after}, cloud = {...queued, state: 'cloud'}, fill = {state: 'queued', mode: 'fill'};
  for (const [state, settings] of [[fresh, imported], [queued, {}], [queued, undefined], [fill, imported], [cloud, imported], [null, imported]]) assert.equal(sinceImport(state, settings), state);
});
test('one already pressed keeps its mode, so what happened to it is still read, and loses the confirmation', () => {
  const state = sinceImport({...queued, attempt: 'a1', submittedAt: 1}, {importedAt: at.toISOString()});
  assert.deepEqual([state.mode, state.autoConfirmedAt], ['auto', '']);
});
