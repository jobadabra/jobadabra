// A form our server keeps open, through the real drawer (renderer/pages/held-live.js in session-live.js) over fictional calls: it is offered, opened, sent once, and with none the drawer is what it was.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
const IDLE = {state: 'idle', reason: '', at: 0, confirmed: false}, FORM = {held: true, until: 0, ended: '', copyUntil: 0, check: false};
let held = {link: 'closed', form: FORM, press: IDLE, next: 'send'}, event = () => {};
const calls = [];
const known = {livePage: async () => ({open: null, held}), liveOpen: async id => { calls.push(['open', id]); return {ok: true}; }, liveClose: async id => { calls.push(['close', id]); }, liveSubmit: async id => { calls.push(['send', id]); return {ok: true}; }, onLiveEvent: fn => { event = fn; }};
globalThis.window.pilot = new Proxy(known, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const itemOf = id => ({id, kind: 'form', url: `https://jobs.example.test/${id}`, company: 'Northwind', title: 'Engineer', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'filled_on_server', kept: true, server: {saved: true}}});
const tick = async () => { for (let i = 0; i < 6; i += 1) await new Promise(done => setImmediate(done)); };
const buttons = () => [...doc.getElementById('ss-actions').querySelectorAll('button')].map(node => node.textContent.trim()).filter(Boolean);
const press = words => { const node = [...doc.querySelectorAll('button')].find(one => one.textContent.trim() === words); assert.ok(node, `no button ${words}`); node.dispatch('click', {currentTarget: node}); };
const title = () => doc.getElementById('ss-next-title').textContent;

test('a held form is opened, then sent from the drawer', async t => {
  t.after(closeLive);
  renderLive(itemOf('a'), {}); await tick();
  assert.deepEqual([title(), buttons().includes('Open form'), buttons().includes('Continue')], ['Ready to send', true, false], 'never filled again while it is open there');
  press('Open form'); await tick();
  assert.deepEqual(calls, [['open', 'a']]);
  event({session: 'a', message: {kind: 'state', link: 'open', form: FORM, press: IDLE, next: 'send'}});
  assert.equal(buttons().includes('Send'), false, 'the page has not said yet what it needs');
  event({session: 'a', message: {kind: 'needs', fields: 2, filled: 2, left: []}});
  press('Send'); await tick();
  assert.deepEqual(calls, [['open', 'a'], ['send', 'a']]);
  event({session: 'a', message: {kind: 'state', link: 'open', form: FORM, press: {...IDLE, state: 'asking'}, next: 'wait'}});
  assert.deepEqual([title(), buttons().includes('Send')], ['Sending your application', false]);
  event({session: 'a', message: {kind: 'state', link: 'offline', form: FORM, press: IDLE, next: 'wait'}});
  assert.equal(title(), 'No connection');
  event({session: 'a', message: {kind: 'state', link: 'ended', form: {...FORM, held: false, ended: 'hold_over'}, press: IDLE, next: 'send'}});
  assert.deepEqual([title(), buttons().includes('Continue')], ['Filled on our servers. Only Send is left', true]);
});

test('Hide hides the picture and keeps the connection Send needs', async t => {
  t.after(closeLive);
  held = {link: 'closed', form: FORM, press: IDLE, next: 'send'}; calls.length = 0;
  renderLive(itemOf('h'), {}); await tick();
  press('Open form'); await tick();
  event({session: 'h', message: {kind: 'state', link: 'open', form: FORM, press: IDLE, next: 'send'}});
  event({session: 'h', message: {kind: 'needs', fields: 2, filled: 2, left: []}});
  calls.length = 0;
  press('Hide'); await tick();
  assert.deepEqual([calls, buttons().includes('Send')], [[], true]);
  closeLive();
  assert.deepEqual(calls, [['close', 'h']], 'leaving the drawer ends it');
});

test('with no held form the drawer offers Continue, as before', async t => {
  t.after(closeLive);
  held = null;
  renderLive(itemOf('b'), {}); await tick();
  assert.deepEqual([title(), buttons().includes('Continue'), buttons().includes('Open form')], ['Filled on our servers. Only Send is left', true, false]);
});

test('a Send that may have gone asks "did it go?", and follows what the site knows by now', async t => {
  t.after(closeLive);
  const item = itemOf('c');
  Object.assign(item.background, {reason: 'submission_outcome_unknown', submittedAt: 1});
  held = {link: 'ended', form: {...FORM, held: false, ended: 'not_held'}, press: {...IDLE, untold: true}, next: 'send'};
  renderLive(item, {unsure: () => []}); await tick();
  assert.deepEqual([buttons().includes('Continue'), buttons().includes('Open form')], [false, false], 'never filled again on a guess');
  closeLive();
  held = {link: 'ended', form: {...FORM, held: false, ended: 'not_held'}, press: {state: 'sent', reason: 'answered', at: 1, confirmed: true}, next: 'sent'};
  renderLive(item, {unsure: () => []}); await tick();
  assert.equal(title(), 'Sent');
});

test('a first look that got no answer is made again, so the held form still shows', async t => {
  t.after(closeLive);
  t.mock.timers.enable({apis: ['setTimeout']});
  const answers = known.livePage;
  t.after(() => { known.livePage = answers; });
  held = {link: 'closed', form: FORM, press: IDLE, next: 'send'};
  known.livePage = async () => { throw new Error('no answer'); };
  renderLive(itemOf('r'), {}); await tick();
  assert.equal(buttons().includes('Open form'), false);
  known.livePage = answers;
  t.mock.timers.tick(10000); await tick();
  assert.equal(buttons().includes('Open form'), true);
});
