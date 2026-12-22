// The Applying card shows important missing-letter setup even with every required field complete, using the same server-derived state.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
for (const name of ['setTimeout', 'setInterval']) { const real = globalThis[name]; globalThis[name] = (...args) => { const timer = real(...args); timer?.unref?.(); return timer; }; }
const html = readScreenSource(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
for (const id of new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]))) document.body.append(Object.assign(document.createElement('div'), {id}));
const status = {state: 'draft', ready: false, reason: 'Your cover letter is a draft and needs review.', action: 'Review cover letter'};
window.pilot = new Proxy({cvOf: async (_url, given) => ({tailored: false, coverLetterStatus: given ? {state: 'ready', ready: true, source: 'form'} : status})}, {get: (obj, key) => obj[key] || (() => null)});
const {shared} = await import('../../../renderer/pages/shared.js');
shared.state = {settings: {}};
shared.allJobs = [];
shared.formsOpen = new Set();
const {showFormCard, tailorFor} = await import('../../../renderer/pages/session-form-card.js');

test('Applying shows HIGH PRIORITY, the approval action and no ready badge for a missing approved letter', async () => {
  showFormCard({id: 'fictional', url: 'https://example.test/job', kind: 'form', status: 'done', inChrome: true}, {total: 3, left: 0, ready: true, letterAsked: true});
  await new Promise(resolve => setImmediate(resolve));
  const row = document.getElementById('ss-before-letter');
  assert.ok(row, 'missing-letter row exists');
  assert.equal(row.hidden, false);
  assert.match(document.getElementById('ss-before-letter-title').textContent, /HIGH PRIORITY/);
  assert.equal(document.getElementById('ss-before-letter-btn').textContent, status.action);
  assert.doesNotMatch(document.getElementById('ss-form-pill').textContent, /Ready to submit/);
});


test('an observed written letter on this form clears setup without writing settings', async () => {
  showFormCard({id: 'fictional', url: 'https://example.test/job', kind: 'form', status: 'done', inChrome: true}, {total: 3, left: 0, ready: true, letterGiven: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.getElementById('ss-before-letter').hidden, true);
  assert.match(document.getElementById('ss-form-pill').textContent, /Ready to submit/);
});

test('tailoring redraw retains the observed written letter', async () => {
  const calls = [];
  window.pilot.cvOf = async (_url, given) => {calls.push(given); return {tailored: false, coverLetterStatus: given ? {state: 'ready', ready: true} : status};};
  window.pilot.tailorCv = async () => ({ok: true});
  const url = 'https://example.test/tailor-letter';
  shared.allJobs = [{url, code: 'fictional', title: 'Example role', company: 'Example'}];
  showFormCard({id: 'fictional', url, kind: 'form', status: 'done', inChrome: true}, {total: 3, left: 0, ready: true, letterGiven: true, letterAsked: true});
  await new Promise(resolve => setImmediate(resolve));
  await tailorFor({id: 'fictional', url, kind: 'form', status: 'done', inChrome: true});   // ⋯ → Tailor my CV (owner, 9 Dec 2026: the CV row moved into ⋯)
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [true, true]);
  assert.equal(document.getElementById('ss-before-letter').hidden, true);
});

test('a form that asks for no letter remains ready while general letter setup is pending', async () => {
  showFormCard({id: 'fictional', url: 'https://example.test/no-letter', kind: 'form', status: 'done', inChrome: true}, {total: 3, left: 0, ready: true, letterAsked: false});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.getElementById('ss-before-letter').hidden, true);
  assert.match(document.getElementById('ss-form-pill').textContent, /Ready to submit/);
});


test('Applying forwards failed delivery and offers the same manual recovery state', async () => {
  const calls = [];
  window.pilot.cvOf = async (url, given, failed) => {
    calls.push({url, given, failed});
    return {tailored: false, coverLetterStatus: {state: 'delivery-failed', ready: false, reason: 'The form did not keep the cover letter.', action: 'Open cover letter'}};
  };
  const url = 'https://example.test/letter-reveal-failed';
  showFormCard({id: 'fictional', url, kind: 'form', status: 'done', inChrome: true}, {total: 3, left: 0, ready: true, letterAsked: true, letterFailed: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [{url, given: false, failed: true}]);
  assert.equal(document.getElementById('ss-before-letter').hidden, false);
  assert.match(document.getElementById('ss-before-letter-sub').textContent, /form did not keep/);
  assert.equal(document.getElementById('ss-before-letter-btn').textContent, 'Open cover letter');
  assert.doesNotMatch(document.getElementById('ss-form-pill').textContent, /Ready to submit/);
});

// A135, Claude's note on #5188: the drawer's "one more left" for a letter must not outlive what is known. A check with no answer, or a form card no longer drawn, clears it.
test('A135: the letter counted as one more left is cleared when the check finds nothing or the form card is no longer drawn', async () => {
  const {letterLeft} = await import('../../../renderer/letter-open.js');
  const item = {id: 'stale', url: 'https://example.test/stale', kind: 'form', status: 'done', inChrome: true};
  const before = window.pilot.cvOf;
  try {
    window.pilot.cvOf = async () => ({tailored: false, coverLetterStatus: status});
    showFormCard(item, {total: 3, left: 1, letterAsked: true});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(letterLeft('stale'), 1, 'positive control: a letter not ready is one more left');
    window.pilot.cvOf = async () => null;
    showFormCard({...item, url: 'https://example.test/stale-2'}, {total: 3, left: 1, letterAsked: true});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(letterLeft('stale'), 0, 'the check found nothing: not counted');
    window.pilot.cvOf = async () => ({tailored: false, coverLetterStatus: status});
    showFormCard({...item, url: 'https://example.test/stale-3'}, {total: 3, left: 1, letterAsked: true});
    await new Promise(resolve => setImmediate(resolve));
    showFormCard(item, {total: 0, left: 0});   // the form card is not drawn: nothing to count
    assert.equal(letterLeft('stale'), 0, 'no form card: not counted');
  } finally { window.pilot.cvOf = before; }
});

// A135, Claude's second note on #5188: a check still running when the card hides must not count the letter again,
// and a draw of another application must not drop this application's own answer.
test('A135: a letter check that answers late counts only for the latest draw of its own application', async () => {
  const {letterLeft} = await import('../../../renderer/letter-open.js');
  const before = window.pilot.cvOf;
  const late = [];
  window.pilot.cvOf = url => new Promise(resolve => late.push({url, answer: () => resolve({tailored: false, coverLetterStatus: status})}));
  const tick = () => new Promise(resolve => setImmediate(resolve));
  try {
    const a = {id: 'late-a', url: 'https://example.test/late-a', kind: 'form', status: 'done', inChrome: true};
    showFormCard(a, {total: 3, left: 1, letterAsked: true});
    showFormCard(a, {total: 0, left: 0});   // the card hides while the check runs
    late.shift().answer(); await tick();
    assert.equal(letterLeft('late-a'), 0, 'a hidden card counts no letter, even when its check answers late');
    const b = {id: 'late-b', url: 'https://example.test/late-b', kind: 'form', status: 'done', inChrome: true};
    showFormCard({...a, url: 'https://example.test/late-a2'}, {total: 3, left: 1, letterAsked: true});   // a new address: the 4 s answer cache does not answer it
    showFormCard(b, {total: 3, left: 1, letterAsked: false});   // another application drawn before A's answer
    late.shift().answer(); late.shift().answer(); await tick();
    assert.equal(letterLeft('late-a'), 1, "A's own answer still counts for A");
  } finally { window.pilot.cvOf = before; }
});
