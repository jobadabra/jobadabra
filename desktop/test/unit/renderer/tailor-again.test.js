// Documents → Tailored CV → "Tailor again" (renderer/job-drawer/tab-documents.js; a tester, 12 Dec 2026: after replacing their CV they could not make the tailored one again).
// The real tab on tiny-dom; the app's answers are resolved by hand.
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {documentsTab} = await import('../../../renderer/job-drawer/tab-documents.js');
const settle = () => new Promise(resolve => { setImmediate(resolve); });
async function card({working = false} = {}) {
  const calls = [], opened = [], state = {redrawn: 0, working};
  let answer;
  globalThis.window.pilot = {
    cvOf: async () => ({tailored: true, working: state.working, tailorError: state.tailorError || ''}), jobLetter: async () => null, openTailoredCv: code => opened.push(code),
    tailorCv: (...args) => { calls.push(args); return new Promise(resolve => { answer = resolve; }); },
  };
  const job = {code: 'J1', title: 'SRE', company: 'Acme', url: 'https://example.test/1', tailored: true};
  const [cv] = documentsTab({job, parts: {documents: []}}, () => { state.redrawn += 1; });
  await settle();
  const button = name => cv.querySelectorAll('button').find(node => node.textContent.trim() === name);
  return {cv, calls, opened, state, button, answer: async value => { answer(value); await settle(); }};
}

test('a tailored CV can be tailored again; the one they have still opens until the new one is ready', async () => {
  const c = await card();
  c.button('Tailor again').click();
  assert.deepEqual(c.calls, [['J1', 'SRE · Acme', 'https://example.test/1']]);
  assert.match(c.cv.textContent, /The CV you have now stays until the new one is ready/);
  assert.equal(c.button('Tailor again'), undefined, 'a second run cannot be started');
  c.button('Open').click();
  assert.deepEqual(c.opened, ['J1']);
  assert.equal(c.state.redrawn, 0);
  await c.answer({ok: true});
  assert.equal(c.state.redrawn, 1, 'the tab is drawn from the new CV and letter');
});

test('a failure says why, says the old CV is still ready, and can be tried again', async () => {
  const c = await card();
  c.button('Tailor again').click();
  await c.answer({ok: false, error: 'The AI is busy'});
  assert.match(c.cv.textContent, /Ready.*Failed.*The AI is busy/);
  assert.equal(c.state.redrawn, 0);
  c.button('Tailor again').click();
  assert.equal(c.calls.length, 2);
  await c.answer({ok: true});
});

test('a tab opened during a run shows it, and is drawn again when the run ends', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const c = await card({working: true});
  assert.match(c.cv.textContent, /The CV you have now stays/);
  assert.equal(c.button('Tailor again'), undefined);
  c.state.working = false;
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(c.state.redrawn, 1);
});

test('a run that failed while the tab was closed says why when it ends; the old CV stays ready', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const c = await card({working: true});
  Object.assign(c.state, {working: false, tailorError: 'The AI is busy'});
  t.mock.timers.tick(2000);
  await settle();
  assert.match(c.cv.textContent, /Ready.*Failed.*The AI is busy/);
  assert.equal(c.state.redrawn, 0);
  assert.ok(c.button('Tailor again'), 'it can be tried again');
});
