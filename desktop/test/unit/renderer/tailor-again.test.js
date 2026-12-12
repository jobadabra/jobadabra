// Documents → Tailored CV → "Tell the AI what to change" and "Tailor again" (renderer/job-drawer/tab-documents.js, tailor-again.js; a tester, 12 Dec 2026: after replacing their CV
// they could not make the tailored one again). The real tab on tiny-dom; the app's answers are resolved by hand.
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {documentsTab} = await import('../../../renderer/job-drawer/tab-documents.js');
const settle = () => new Promise(resolve => { setImmediate(resolve); });
const FACT = {kind: 'bullet', text: 'Led the migration.', job: 0, role: 0, where: 'SRE · Acme'};

async function card({working = false, ask = '', facts = []} = {}) {
  const calls = [], opened = [], asked = [], state = {redrawn: 0, working};
  let answer;
  globalThis.window.pilot = {
    cvOf: async () => ({tailored: true, working: state.working, ask, tailorError: state.tailorError || ''}), jobLetter: async () => null, openTailoredCv: code => opened.push(code),
    tailorRequest: async words => { asked.push(words); return {ok: true, facts}; },
    tailorCv: (...args) => { calls.push(args); return new Promise(resolve => { answer = resolve; }); },
  };
  const job = {code: 'J1', title: 'SRE', company: 'Acme', url: 'https://example.test/1', tailored: true};
  const [cv] = documentsTab({job, parts: {documents: []}}, () => { state.redrawn += 1; });
  await settle();
  const button = name => cv.querySelectorAll('button').find(node => node.textContent.trim() === name);
  return {cv, calls, opened, asked, state, button, box: cv.querySelector('textarea'), press: async name => { button(name).click(); await settle(); }, answer: async value => { answer(value); await settle(); }};
}

test('an empty box is a plain new try; the CV they have still opens until the new one is ready', async () => {
  const c = await card();
  await c.press('Tailor again');
  assert.deepEqual(c.asked, [], 'nothing was asked, so nothing is read');
  assert.deepEqual(c.calls, [['J1', 'SRE · Acme', 'https://example.test/1', {ask: ''}]]);
  assert.match(c.cv.textContent, /The CV you have now stays until the new one is ready/);
  assert.equal(c.button('Tailor again').disabled, true, 'a second run cannot be started');
  c.button('Open').click();
  assert.deepEqual(c.opened, ['J1']);
  assert.equal(c.state.redrawn, 0);
  await c.answer({ok: true});
  assert.equal(c.state.redrawn, 1, 'the tab is drawn once, from the new CV and letter');
});

test('a request about wording only goes straight to the CV', async () => {
  const c = await card();
  c.box.value = ' Shorter summary ';
  await c.press('Tailor again');
  assert.deepEqual([c.asked, c.calls[0][3]], [['Shorter summary'], {ask: 'Shorter summary'}]);
  await c.answer({ok: true});
});

test('something new about the person is shown first: saved, left out, or cancelled', async () => {
  for (const [name, sent] of [['Save and tailor', {ask: 'I led it', use: [FACT]}], ['Tailor without it', {ask: 'I led it', skip: [FACT]}], ['Cancel', null]]) {
    const c = await card({facts: [FACT]});
    c.box.value = 'I led it';
    await c.press('Tailor again');
    assert.match(c.cv.textContent, /New for your Experience.*Led the migration\..*SRE · Acme/);
    assert.deepEqual(c.calls, [], 'nothing is written before the answer');
    await c.press(name);
    assert.deepEqual(c.calls.map(call => call[3]), sent ? [sent] : [], name);
    assert.doesNotMatch(c.cv.textContent, /New for your Experience/);
    assert.equal(c.box.value, 'I led it');
    if (sent) await c.answer({ok: true});   // a run left open would keep its timer
  }
});

test('a failure says why, keeps the words and can be tried again', async () => {
  const c = await card({ask: 'Shorter summary'});
  assert.equal(c.box.value, 'Shorter summary', 'the last request is there to change or clear');
  await c.press('Tailor again');
  await c.answer({ok: false, error: 'The AI is busy'});
  assert.match(c.cv.textContent, /Failed.*The AI is busy/);
  assert.deepEqual([c.box.value, c.state.redrawn], ['Shorter summary', 0]);
  await c.press('Tailor again');
  assert.equal(c.calls.length, 2);
  await c.answer({ok: true});
});

test('a tab opened during a run shows it, and is drawn again when the run ends', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const c = await card({working: true});
  assert.match(c.cv.textContent, /The CV you have now stays/);
  assert.equal(c.button('Tailor again').disabled, true);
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
  assert.equal(c.button('Tailor again').disabled, false, 'it can be tried again');
});
