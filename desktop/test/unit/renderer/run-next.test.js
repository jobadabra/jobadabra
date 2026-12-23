// The one line in the footer of a run's panel (renderer/run-next.js): every state says what to do next, or that nothing is asked of you.
import test from 'node:test';
import assert from 'node:assert/strict';
import {nextLine} from '../../../renderer/run-next.js';
import {failureHead, runPill} from '../../../renderer/run-status.js';
import {messages} from '../../../i18n/catalogs/pages/run-panel.js';

test('each state of a run has its own next step', () => {
  const ok = {kind: 'search', ok: true, new: 3};
  assert.equal(nextLine(null), '');
  assert.equal(nextLine({kind: 'mail', waiting: true}), 'It starts by itself.');
  assert.match(nextLine({kind: 'mail', live: true}), /^You can close this\./);
  assert.equal(nextLine(ok, {next: true}), 'Next: look at the new jobs.');
  assert.equal(nextLine({...ok, new: 0}, {helping: true}), 'Next: widen your search to find more.');
  assert.equal(nextLine({kind: 'mail', ok: true}), 'Nothing for you to do.');
  assert.equal(nextLine({kind: 'mail', ok: false}, {rerun: true}), 'Next: run it again.');
  assert.equal(nextLine({kind: 'mail', ok: false}, {rerun: true, hint: 'It resets at 3pm; run it again then.'}), 'It resets at 3pm; run it again then.', 'the box\'s own way out comes first');
});

test('never "nothing to do" on a run that failed or left something undone', () => {
  assert.equal(nextLine({kind: 'search', ok: false}), '');
  assert.equal(nextLine({kind: 'search', ok: false, skipped: 'Your free trial is over.'}), '');
  assert.equal(nextLine({kind: 'visits', ok: true, warned: true}), '');
});

test('a run you stopped says you stopped it, never "stopped unexpectedly"', () => {
  const run = {kind: 'search', ok: false, stopped: 'you'}, head = failureHead(run, 'Find jobs');
  assert.equal(head.title, 'You stopped Find jobs');
  assert.equal(head.fix.rerun, true);
  assert.deepEqual(runPill(run), ['Stopped by you', 'neutral']);
});

test('every line exists in the seven languages', () => {
  const keys = Object.keys(messages.en).sort();
  assert.deepEqual(Object.keys(messages).sort(), ['de', 'en', 'es', 'fr', 'it', 'ro', 'ru']);
  for (const [locale, words] of Object.entries(messages)) assert.deepEqual(Object.keys(words).sort(), keys, locale);
});
