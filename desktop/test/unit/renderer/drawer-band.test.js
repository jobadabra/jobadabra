// The drawer's top card (renderer/pages/drawer-band.js) as the person sees it, through the real renderer over fictional sessions (owner's design A, 22 Dec 2026): one Watch live / Hide button in one place,
// Details only once Send was pressed, and a spinner that turns while the app works and stops in every end.
import assert from 'node:assert/strict';
import {mock, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
const known = {livePage: async () => ({open: true}), reviewRead: async () => ({ok: true, rows: [], saved: [], open: []}), liveOpen: async () => ({ok: true})};
globalThis.window.pilot = new Proxy(known, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');

const NOW = Date.UTC(2026, 11, 22, 12);
mock.timers.enable({apis: ['Date'], now: NOW});
const UNSURE = {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: NOW};
const STATES = {
  filling: {background: {state: 'filling'}, live: true, details: false, spins: true},
  questions: {background: {state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, pending: ['Notice period']}, live: true, details: false, spins: false},
  check: {background: {state: 'needs_user_handoff', reason: 'captcha'}, live: true, details: false, spins: false},
  ready: {background: {state: 'ready_for_review', readyAt: 1, readyToSendAt: 1}, live: true, details: false, spins: false},
  pressing: {background: {state: 'ready_for_review', readyAt: 1, readyToSendAt: 1, send: {step: 'pressing', at: NOW, since: NOW}}, details: true, spins: true},
  waiting: {background: {state: 'submitting', submittedAt: NOW}, details: true, spins: true},
  unsure: {background: UNSURE, details: true, spins: false},
  refused: {background: {...UNSURE, afterPress: 'spam'}, details: true, spins: false},
};
const tick = async () => { for (let i = 0; i < 6; i += 1) await new Promise(done => setImmediate(done)); };
const show = async (name, background) => { renderLive({id: name, kind: 'form', url: `https://jobs.example.test/${name}`, company: 'Northwind', title: 'Engineer', status: 'running', background: {mode: 'fill', ...background}}, {unsure: () => []}); await tick(); };
const all = selector => [...doc.getElementById('ss-question').querySelectorAll(selector)];
const words = selector => all(selector).map(node => node.textContent.trim());

for (const [name, want] of Object.entries(STATES)) {
  test(`${name}: Details ${want.details ? 'shown' : 'hidden'}, ${want.spins ? 'a spinner' : 'no spinner'}, at most one live button and always in the corner`, async t => {
    t.after(closeLive);
    await show(name, want.background);
    assert.equal(all('.status-more').length, want.details ? 1 : 0);
    assert.equal(all('.status-path').length, want.details ? 1 : 0, 'no steps are hidden behind a button that is not there');
    assert.equal(all('.status-sign .spinner').length, want.spins ? 1 : 0);
    const live = words('button').filter(said => said === 'Watch live');
    assert.deepEqual(live, words('.status-corner button').filter(said => said === 'Watch live'), 'nowhere else');
    assert.ok(live.length <= 1);
    if (want.live) assert.equal(live.length, 1, 'its page is open, so it can be watched');
  });
}

test('the same spot says Hide while the picture shows, and Watch live again after', async t => {
  t.after(closeLive);
  await show('questions', STATES.questions.background);
  const corner = () => all('.status-corner button')[0];
  corner().dispatch('click', {currentTarget: corner()}); await tick();
  assert.deepEqual(words('.status-corner button'), ['Hide']);
  corner().dispatch('click', {currentTarget: corner()}); await tick();
  assert.deepEqual(words('.status-corner button'), ['Watch live']);
});

test('Details opens the steps and a redraw keeps them open', async t => {
  t.after(closeLive);
  await show('waiting', STATES.waiting.background);
  assert.equal(all('.status-path')[0].hidden, true);
  all('.status-more')[0].dispatch('click', {});
  assert.equal(all('.status-path')[0].hidden, false);
  await show('waiting', {...STATES.waiting.background, submittedAt: NOW - 1000});
  assert.equal(all('.status-path')[0].hidden, false);
});

test('while a Send is at work the main button is off and says Sending…, and it is gone once the outcome is known', async t => {
  t.after(closeLive);
  const main = () => [...doc.getElementById('ss-actions').querySelectorAll('button')].find(node => /Sending/.test(node.textContent));
  await show('one', STATES.pressing.background);
  assert.deepEqual([!!main(), !!main()?.disabled], [true, true]);
  await show('one', STATES.unsure.background);
  assert.equal(main(), undefined);
});
