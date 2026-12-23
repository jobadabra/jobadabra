// The code a site e-mails after Send, through the real drawer (renderer/pages/code-step.js in session-live.js) over fictional calls: one step, one box, Send off until the page holds the code.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
let page = {asks: true, boxes: 8, filled: 0, address: 'ada@example.com', sending: false, refused: false};
const calls = [];
const known = {livePage: async () => ({open: true}), liveOpen: async id => { calls.push(['open', id]); return {ok: true}; }, onLiveEvent: () => {}, codeLook: async () => page,
  codeUse: async (id, code) => { calls.push(['use', code]); page = {...page, filled: 8, refused: false}; return {ok: true}; }, codeSend: async id => { calls.push(['send', id]); page = {...page, sending: true}; return {ok: true}; }};
globalThis.window.pilot = new Proxy(known, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const itemOf = id => ({id, kind: 'form', url: `https://jobs.example.test/${id}`, company: 'Northwind', title: 'Engineer', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'captcha_runtime', submittedAt: Date.now()}});
const tick = async () => { for (let i = 0; i < 8; i += 1) await new Promise(done => setImmediate(done)); };
const actions = () => [...doc.getElementById('ss-actions').querySelectorAll('button')], named = words => [...doc.querySelectorAll('button')].find(one => one.textContent.trim() === words);
const press = node => node.dispatch('click', {currentTarget: node});
const said = () => [doc.querySelector('.status-title').textContent, doc.querySelector('.status-text').textContent];
const shown = async (id, next) => { page = next; closeLive(); renderLive(itemOf(id), {}); await tick(); };

test('one box, Use, then Send, and the live page only when asked', async t => {
  t.after(closeLive);
  await shown('a', page);
  assert.deepEqual(said(), ['Enter the code from your email', 'The site sent it to ada@example.com.']);
  assert.deepEqual([actions()[0].textContent, actions()[0].disabled, actions().length, calls], ['Send', true, 2, []], 'Send waits, the eye beside it, no live page opened by itself');
  const input = doc.querySelector('.code-step input');
  input.value = 'K7QX'; input.dispatch('input', {});
  assert.equal(named('Use').disabled, true, 'not the whole code yet');
  input.value = 'K7QX92MB'; input.dispatch('input', {});
  press(named('Use')); await tick();
  assert.deepEqual([said(), actions()[0].disabled], [['Press Send', 'The code is in the form.'], false]);
  press(actions()[0]); await tick();
  assert.deepEqual(calls, [['use', 'K7QX92MB'], ['send', 'a']]);
  assert.equal(said()[0], 'Sending your application');
});

test('a refused code, a new code, an unknown address', async t => {
  t.after(closeLive);
  const asks = {asks: true, boxes: 8, filled: 0, address: '', sending: false, refused: false};
  await shown('b', {...asks, refused: true});
  assert.deepEqual([said(), actions()[0].disabled], [['Enter the code from your email', 'The site did not accept this code. Check the newest email and paste it again.'], true]);
  await shown('c', asks);
  assert.equal(said()[1], 'The site sent it by email.');
});

test('a check that is no code keeps its own card', async t => {
  t.after(closeLive);
  await shown('d', {asks: false});
  assert.equal(doc.querySelector('.code-step'), null);
  assert.notEqual(said()[0], 'Enter the code from your email');
});
