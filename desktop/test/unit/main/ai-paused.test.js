// The "AI paused" line's one record (lib/ai-paused.js): kept from the run that stopped until an AI answers again.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {notePaused, notePausedSafely, watchPaused} from '../../../lib/ai-paused.js';
import {keyWorked, planHeard} from '../../../lib/ai/refusals.js';

const store = (settings = {}) => ({settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); }});
const stopped = {engine: 'gemini', answered: 0, stopped: 'limit'}, now = () => 'T';

test('a stop is kept, a run that asked no AI changes nothing, a run whose AI answered clears it', () => {
  const storage = store();
  notePaused(storage, stopped, now);
  assert.deepEqual(storage.settings().aiPaused, {engine: 'gemini', reason: 'limit', at: 'T'});
  notePaused(storage, null, now);
  notePaused(storage, {engine: 'api', answered: 0, stopped: 'builtIn'}, now);
  assert.equal(storage.settings().aiPaused.engine, 'gemini');
  notePaused(storage, {engine: 'gemini', answered: 3, stopped: ''}, now);
  assert.equal(storage.settings().aiPaused, null);
});

test('a good answer to the app\'s own call with that AI clears it; another AI\'s answer does not', t => {
  const storage = store();
  t.after(watchPaused(() => storage));
  notePaused(storage, stopped, now);
  keyWorked('openai', 'k');
  planHeard('google', null);   // Antigravity answered, not the Gemini key
  assert.equal(storage.settings().aiPaused?.engine, 'gemini');
  keyWorked('gemini', 'k');
  assert.equal(storage.settings().aiPaused, null);
  notePaused(storage, {engine: 'antigravity', answered: 0, stopped: 'unusable'}, now);
  planHeard('google', null);
  assert.equal(storage.settings().aiPaused, null);
});

test('a mark that cannot be saved is logged and never thrown into the finished run', () => {
  const said = [], full = {settings: () => ({}), saveSettings() { throw new Error('disk full'); }};
  notePausedSafely(full, stopped, (area, text) => said.push(text));
  assert.deepEqual(said, ['the paused AI was not saved: disk full']);
});
