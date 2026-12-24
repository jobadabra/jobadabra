// The session page's "Optional questions" card (owner, 9 Oct 2026): the form's empty optional fields, folded, never counted as left, never a consent.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openOnce, opensOptional, optionalLabels} from '../../../renderer/optional-questions.js';
import * as review from '../../../lib/review.js';

const read = path => readScreenSource(new URL(`../../../../${path}`, import.meta.url), 'utf8');

test('the card lists the empty optional questions, once each, none on a closed tab or an account page, none already needing you', () => {
  const state = {optional: ['LinkedIn profile', 'Salary expectation', 'LinkedIn profile', '']};
  assert.deepEqual(optionalLabels(state), ['LinkedIn profile', 'Salary expectation']);
  assert.deepEqual(optionalLabels(state, {listed: ['Salary expectation']}), ['LinkedIn profile']);
  assert.deepEqual(optionalLabels(state, {gone: true}), []);
  assert.deepEqual(optionalLabels({...state, account: true}), []);
  assert.deepEqual(optionalLabels(undefined), []);
});

test('the panel reports optional empty fields apart from the required ones, never a consent, and offers their proposals', () => {
  const panel = read('extension/page/review-payload.js');   // the report moved out of review.js (E, 13 Oct 2026)
  assert.match(panel, /optional: state\.list\.filter\(f => !f\.required && !f\.ai && !f\.filled && !\(agree\.test\(f\.label\) \|\| f\.category === 'legal'\)\)/);
  assert.match(panel, /proposals: state\.list\.filter\(f => !f\.filled && \(f\.suggested \|\| f\.wants\) && !\(state\.manual \|\| \[\]\)\.includes\(f\) && \(f\.required \|\| f\.ai \|\| !\(agree\.test\(f\.label\) \|\| f\.category === 'legal'\)\)/);
  assert.match(panel, /pending: asked\.filter\(f => \(f\.required \|\| f\.ai \|\| f\.draft\) && !f\.filled\)/, 'what is left stays required-only, plus a draft nobody has read; the site\'s check is never a question (A166)');
});

test('the app keeps the optional list from the report, apart from what is left', () => {
  const sessions = [{id: 's1', url: 'https://jobs.example.test/apply/1', kind: 'form', company: 'Example'}];
  review.report(sessions, {url: 'https://jobs.example.test/apply/1', session: 's1', left: 1, total: 3, pending: ['Email'], optional: ['LinkedIn profile', 7]});
  const state = review.allStates().find(item => item.id === 's1');
  assert.deepEqual(state?.optional, ['LinkedIn profile', '7']);
  assert.deepEqual(state?.pending, ['Email']);
});

test('the session page shows the card after the needs card, and the count never includes it', () => {
  const page = read('desktop/renderer/pages/session-next-step.js'), needs = read('desktop/renderer/pages/session-needs.js'), html = read('desktop/renderer/index.html');
  assert.match(page, /updateNeedsCount\(\);\n  showOptional\(item, \{gone, listed: empty\}\);/);
  assert.match(needs, /querySelectorAll\('#ss-needs \.ss-need:not\(\.is-done\)'\)/, 'actions remaining counts only #ss-needs');
  assert.ok(html.indexOf('id="ss-optional-card"') > html.indexOf('id="ss-needs-card"'));
});

test('A302: on a full form the card opens by itself, so the empty questions are seen by name before Send', () => {
  assert.equal(opensOptional({count: {total: 5, left: 0}}, ['Day rate']), true);
  for (const state of [{count: {total: 5, left: 1}}, {count: {total: 0, left: 0}}, {}]) assert.equal(opensOptional(state, ['Day rate']), false);
  assert.equal(opensOptional({count: {total: 5, left: 0}}, []), false);
});

// The drawer part of A302 has no picture (the demo app has no open form): this is its proof (pages/session-optional.js showOptional calls openOnce on the card).
test('A302: the drawer opens the optional questions once per job; a fold by the person stays; never while something required is left', () => {
  const card = {classList: {open: false, toggle(name, on) { if (name === 'is-open') this.open = on; }, remove(name) { if (name === 'is-open') this.open = false; }}};
  const opened = new Set(), full = {count: {total: 5, left: 0}}, labels = ['Expected day rate', 'Availability'];
  assert.equal(openOnce(card, 'job', {count: {total: 5, left: 1}}, labels, opened), false);
  assert.equal(card.classList.open, false, 'something required is left: folded');
  assert.equal(openOnce(card, 'job', full, labels, opened), true);
  assert.equal(card.classList.open, true, 'nothing required left: opened for the person');
  card.classList.remove('is-open');   // the person folds it
  assert.equal(openOnce(card, 'job', full, labels, opened), false);
  assert.equal(card.classList.open, false, 'opened once: the fold stays');
  assert.equal(openOnce(card, 'other', full, [], new Set()), false, 'no empty optional question: nothing to open');
  const source = read('desktop/renderer/pages/session-optional.js');
  assert.match(source, /openOnce\(card, item\.id, state, labels, opened\)/, 'the drawer uses it');
});
