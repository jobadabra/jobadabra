// The "AI paused" line's one record (lib/ai-paused.js): kept from the run that stopped until an AI answers again.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {notePaused, notePausedSafely, watchPaused} from '../../../lib/ai-paused.js';
import {keyWorked, planHeard} from '../../../lib/ai/refusals.js';
import {watchPlanHealth} from '../../../lib/plan-health.js';
import {readiness} from '../../../lib/plan-readiness.js';
import {guide} from '../../../renderer/ai-plan-guide.js';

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

test('a run that found the plan signed out gives Settings its Sign in button, until that AI answers', t => {
  // Why (3 Jan 2027, Sentry APP-7X): only Verify and the app's own calls marked the plan, so after a search's stop the card could still say "ready", with no Sign in.
  const storage = store({claudeCode: {authenticated: true, login: 'signed-in', failure: '', checkedAt: 'T'}});
  t.after(watchPlanHealth(() => storage, {now}));
  const card = () => {
    const last = storage.settings().claudeCode;
    return guide(readiness({installed: true, verified: true, signedIn: last.authenticated, failure: last.failure}), {inApp: true}).actions.map(action => action.id);
  };
  notePaused(storage, {engine: 'cli', answered: 0, stopped: 'signedOut'}, now);
  assert.deepEqual(card(), ['sign-in']);
  notePaused(storage, null, now);
  notePaused(storage, {engine: 'gemini', answered: 2, stopped: ''}, now);
  assert.deepEqual(card(), ['sign-in'], 'another AI answering says nothing of this plan');
  notePaused(storage, {engine: 'cli', answered: 1, stopped: ''}, now);
  assert.deepEqual(card(), []);
});
