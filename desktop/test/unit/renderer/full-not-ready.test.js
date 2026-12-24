// A form with nothing left to fill that was not judged ready: row and drawer say "Filled" and the button opens the live preview at the page's own sending
// button (owner, 23 Dec 2026, on the picture, via coordinator 27: "Yes, ship it (Recommended)"; "Never say \"Filled\" when the page's own count is unknown or above 0").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {nextStep} from '../../../renderer/next-step.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('div')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${this.getAttribute?.('aria-disabled') || ''}`; }});
doc.getElementById = id => find(id) || (node => { node.id = id; doc.body.append(node); return node; })(doc.createElement('div'));
const calls = [];
globalThis.window.pilot = new Proxy({
  state: async () => ({settings: {}}), livePage: async () => ({open: true}), liveOpen: async () => { calls.push('open'); return {ok: true}; },
  liveShowSend: async id => { calls.push(`show ${id}`); return {ok: true}; }, liveSubmit: async () => { calls.push('SEND'); return {ok: true}; },
}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
(await import('../../../renderer/pages/session-menu.js')).init(new Proxy({}, {get: () => () => []}));
const {markOf} = await import('../../../renderer/step-mark.js');
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
const held = count => ({id: 'full', kind: 'form', url: 'https://jobs.example.test/full', company: 'Northwind', title: 'Engineer',
  background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', ...(count ? {count} : {})}});
const footer = () => [...doc.getElementById('ss-actions').querySelectorAll('button')];

test('the row: Filled only on the page\'s own count of 0 left', () => {
  const step = (count, live) => nextStep(held(count), live ? {left: live} : {})[0];
  assert.equal(step({total: 7, left: 0}), 'ReviewSubmit');
  for (const count of [null, {total: 0, left: 0}, {total: 7, left: 1}]) assert.equal(step(count), 'FinishForm', JSON.stringify(count));
  assert.equal(step({total: 7, left: 0}, 2), 'FinishForm', 'the live page shows fields left');
});

// A302 (seen live 24 Dec 2026): the day rate and availability stood empty and the row said "All filled"; optional questions are named, and they never block.
test('A302: empty optional questions keep the job ready, and the row names them in place of "All filled"', () => {
  const report = {count: {total: 5, left: 0}, optional: ['Day rate', 'Availability']};
  const step = nextStep(held({total: 5, left: 0}), {form: report});
  assert.deepEqual(step, ['ReviewSubmit', {optional: 2}]);
  assert.deepEqual([markOf(step).text, markOf(step).tone], ['2 optional questions', 'good']);
  assert.equal(markOf(['ReviewSubmit', {optional: 1}]).text, '1 optional question');
  assert.equal(markOf(nextStep(held({total: 5, left: 0}), {form: {...report, optional: []}})).text, 'All filled');
});

test('the drawer says the same, and its button opens the live preview at the page\'s Submit without sending', async t => {
  t.after(closeLive);
  renderLive(held({total: 7, left: 0}), {});
  await settle();
  assert.match(doc.body.textContent, /Review the filled application.*Use the page's own Submit\./);
  const [button, ...more] = footer();
  assert.deepEqual([button.textContent, more.length], ['Review and submit', 0]);
  calls.length = 0;
  button.click(); await settle();
  assert.deepEqual(calls.filter(what => what !== 'open'), ['show full']);
});

test('the drawer never says so on an unknown count', async t => {
  t.after(closeLive);
  renderLive({...held(null), id: 'unknown'}, {});
  await settle();
  assert.deepEqual(footer().map(each => each.textContent), ['Finish in live preview']);
  assert.doesNotMatch(doc.body.textContent, /Review the filled application/);
});


// A331 (seen live in 0.9.112, session 7cce9b2b, via coordinator 27): Continue on a form the app's update closed was refused because the hidden browser did not answer; the toast said "Could not continue" for
// about 15 s and the row looked the same as before. The refusal marks the session (lib/fill-again.js, journey stuck 'browser'), so the row says it while it lasts; Continue stays its one step.
test('A331: a Continue refused because the browser did not answer keeps saying so on its row, until a press goes through', async () => {
  const {markOf} = await import('../../../renderer/step-mark.js');
  const closed = {id: 'gone', kind: 'form', url: 'https://jobs.example.test/gone', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'app_closed', kept: true}};
  const step = nextStep({...closed, stuck: 'browser'}, {});
  assert.deepEqual(step, ['Continue', {silent: true}]);
  assert.deepEqual([markOf(step).text, markOf(step).tone], ['Browser not answering', 'warn']);
  assert.deepEqual(nextStep(closed, {}), ['Continue', {}], 'without the mark: the usual Continue');
});
