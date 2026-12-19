// Plan 3/3, the Jobs check (owner, 19 Dec 2026): "Ready to auto-apply" in the Jobs Show menu and its "Apply to these N" button (renderer/pages/jobs-auto-ready.js).
// Plays a stored check that needs nothing (ready), one that needs an answer and one with a bot check: only the first is ready, and the button carries the drawn rows' codes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the pages' own clocks never keep this process open
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => { let node = found(id); if (!node) { node = doc.createElement('div'); node.id = id; doc.body.append(node); } return node; };   // the pages wire their nodes at import
globalThis.localStorage = {getItem: () => null, setItem: () => {}};
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});
const {shared} = await import('../../../renderer/pages/shared.js');
const {autoReadyUrls, paintApplyButton} = await import('../../../renderer/pages/jobs-auto-ready.js');

const read = extra => ({eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: [], match: {missing: [], unnamed: 0, unjudged: 0}, ...extra});
const job = (code, check) => ({code, url: `https://example.com/jobs/${code}`, title: 'Engineer', company: 'Example', status: 'unreviewed', fit: 80, check});

test('only a checked job that needs nothing from the person is ready to auto-apply', () => {
  shared.allJobs = [job('a', read()), job('b', read({questions: ['Notice period'], match: {missing: [{label: 'Notice period'}], unnamed: 0, unjudged: 0}})), job('c', read({captcha: true})), job('d', null)];
  assert.deepEqual([...autoReadyUrls()], ['https://example.com/jobs/a']);
});

test('the Jobs button reads "Apply to these N" with the rows\' codes only under that filter, and goes back after', () => {
  const button = doc.createElement('button'), label = doc.createElement('span');
  label.textContent = 'Apply to top matches…'; button.append(label);
  const words = {these: count => `Apply to these ${count}`};
  paintApplyButton(button, [job('a'), job('e')], true, words);
  assert.equal(label.textContent, 'Apply to these 2');
  assert.equal(button.dataset.codes, 'a,e');
  paintApplyButton(button, [job('a')], false, words);
  assert.equal(label.textContent, 'Apply to top matches…');
  assert.equal(button.dataset.codes, undefined);
  paintApplyButton(button, [], true, words);
  assert.equal(label.textContent, 'Apply to top matches…', 'an empty filter keeps the usual button');
});

test('a Settings save of "Apply to jobs marked not eligible" counts at once, without a new read of the app state', () => {
  shared.state = {settings: {}};
  shared.allJobs = [job('x', read()), job('a', read())];   // x: its kit marked it not eligible (job.ineligible), its form needs nothing
  shared.allJobs[0].ineligible = true;
  assert.deepEqual([...autoReadyUrls()], ['https://example.com/jobs/a']);
  doc.dispatchEvent(new CustomEvent('apply-saved', {detail: {apply: {allowIneligible: true}, allowIneligible: true}}));
  assert.ok(autoReadyUrls().has('https://example.com/jobs/x'), 'the saved switch lets the not-eligible job in');
});
