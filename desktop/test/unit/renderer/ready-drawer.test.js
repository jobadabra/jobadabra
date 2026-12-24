// The drawer of a form in Ready to send (renderer/pages/ready-drawer.js in session-live.js), through the real renderer over fictional calls: Send waits for the answers, sends those, and says what changed;
// the live page in its own window leaves one line here and comes back when that window closes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('button')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${!!this.disabled}`; }});
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
const ROW = {id: 'page:0', label: 'Email', kind: 'text', value: 'a@example.test', readable: true, required: true};
let read = {ok: true, rows: [ROW], saved: [], open: []}, submit = {ok: true}, windowClosed = () => {}, formReport = () => {};
const calls = [];
const known = {livePage: async () => ({open: true}), reviewRead: async () => read, liveSubmit: async (...args) => { calls.push(['liveSubmit', ...args]); return submit; },
  liveWindowOpen: async (...args) => { calls.push(['liveWindowOpen', ...args]); return {ok: true}; }, liveOpen: async id => { calls.push(['liveOpen', id]); return {ok: true}; }, onLiveWindow: fn => { windowClosed = fn; }, onReview: fn => { formReport = fn; }};
globalThis.window.pilot = new Proxy(known, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const itemOf = id => ({id, kind: 'form', url: `https://jobs.example.test/${id}`, company: 'Northwind', title: 'Engineer', background: {mode: 'fill', state: 'ready_for_review', readyAt: 1, readyToSendAt: 1}});
const tick = async () => { for (let i = 0; i < 6; i += 1) await new Promise(done => setImmediate(done)); };
const button = words => [...doc.querySelectorAll('button')].find(node => node.textContent.trim() === words);
const press = words => { const node = button(words); assert.ok(node, `no button ${words}`); node.dispatch('click', {currentTarget: node}); };
const body = () => doc.getElementById('ss-question').textContent;

test('Send is off until the answers are read and while a required one is empty; it sends the answers shown', async t => {
  t.after(closeLive);
  renderLive(itemOf('a'), {problem: (...said) => calls.push(['problem', ...said])});
  assert.equal(!!button('Send').disabled, true, 'nothing read yet');
  await tick();
  assert.deepEqual([!!button('Send').disabled, doc.getElementById('ss-next-title').textContent], [false, 'Ready to send']);
  assert.match(body(), /Watch live.*Email.*a@example\.test/);
  submit = {ok: false, changed: ['Email']};
  press('Send'); await tick();
  assert.deepEqual(calls.filter(([name]) => name !== 'liveOpen'), [['liveSubmit', 'a', [ROW]], ['problem', 'Not sent: the form changed', 'Read what changed, then press Send again: Email']]);
  assert.match(body(), /Changed since you read it/);
  assert.equal(!!button('Send').disabled, false, 'read again, it can be sent');
  submit = {ok: true};
  press('Send'); await tick();
  assert.deepEqual([!!button('Send'), doc.getElementById('ss-next-title').textContent], [false, 'Sending your application'], 'sent once: nothing left to press again, and the band says so');
});

// 27 on the built drawer, 23 Dec 2026: Send "can't be pressed by mouse, keyboard or an old copy while a question is open". Mouse and keyboard: integration/app/drawer-answer-button.test.js.
test('a Send kept from before a redraw sends nothing once a question is open again, or once another application is shown', async t => {
  t.after(closeLive);
  read = {ok: true, rows: [ROW], saved: [], open: []};
  submit = {ok: false, error: 'no'};
  const sent = () => calls.filter(([name]) => name === 'liveSubmit').length, ready = itemOf('old'), asks = {...ready, background: {...ready.background, state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', pending: ['Salary']}};
  renderLive(ready, {}); await tick();
  const old = button('Send'), pressOld = old.run;   // its own handler: this test's small page has no outerHTML, so drawActions would keep the node and swap the handler
  assert.equal(!!old.disabled, false, 'positive control: it can be pressed');
  calls.length = 0;
  renderLive(asks, {}); await tick();
  pressOld({}); await tick();
  assert.deepEqual([sent(), doc.getElementById('ss-next-title').textContent], [0, '1 question left'], 'nothing sent, and the drawer does not say it is sending');
  renderLive(itemOf('other'), {}); await tick();
  pressOld({}); await tick();
  assert.equal(sent(), 0, 'never the other application');
  renderLive(ready, {problem: () => {}}); await tick();
  button('Send').run({}); await tick();
  assert.equal(sent(), 1, 'positive control: the ready form\'s own Send still asks main to send');
});

test('an empty required answer, or a page that did not answer, keeps Send off', async t => {
  t.after(closeLive);
  read = {ok: true, rows: [{...ROW, value: ''}], saved: [], open: ['Email']};
  renderLive(itemOf('b'), {}); await tick();
  assert.equal(!!button('Send').disabled, true);
  read = {ok: false};
  renderLive(itemOf('c'), {}); await tick();
  assert.equal(!!button('Send').disabled, true);
  assert.match(body(), /did not answer/);
});

test('the live page goes to its own window and comes back here when that closes', async t => {
  t.after(closeLive);
  read = {ok: true, rows: [ROW], saved: [], open: []};
  renderLive(itemOf('d'), {}); await tick();
  calls.length = 0;
  press('Watch live'); await tick();
  press('Own window'); await tick();
  assert.deepEqual(calls, [['liveOpen', 'd'], ['liveWindowOpen', 'd', 'Northwind · Engineer']]);
  assert.match(body(), /The live page is in its own window.*Back to the panel/);
  assert.ok(button('Send') && !button('Send').disabled, 'the answers stay here, and so does Send');
  windowClosed({session: 'd', open: false}); await tick();
  assert.deepEqual(calls.at(-1), ['liveOpen', 'd'], 'the picture is asked for here again; nothing else opened');
  assert.doesNotMatch(body(), /in its own window/);
});

test('a receipt turns the drawer green at once, while its page picture is still the old form and the store has not saved it (A108)', async t => {
  t.after(closeLive);
  read = {ok: true, rows: [ROW], saved: [], open: []};
  renderLive(itemOf('r'), {}); await tick();
  assert.match(body(), /Watch live/);
  const item = itemOf('r');
  renderLive({...item, background: {...item.background, state: 'receipt_confirmed', submittedAt: 2}}, {}); await tick();
  const band = doc.getElementById('ss-question').querySelector('.status-band');
  assert.deepEqual([band.dataset.kind, doc.getElementById('ss-next-title').textContent, !!button('Send')], ['sent', 'Submission confirmed', false]);
  assert.match(body(), /Saving to Sent/);
  assert.doesNotMatch(body(), /Watch live|The live page/, 'the old form is not shown under it');
});

test('A142: a question the form shows empty is no longer open once it is filled there, and an answer that came by itself is marked as not read yet', async t => {
  t.after(closeLive);
  const permit = {id: 'page:1', label: 'Work permit', kind: 'text', value: '', readable: true, required: true};
  read = {ok: true, rows: [ROW, permit], saved: [], open: ['Work permit']};
  renderLive(itemOf('f'), {}); await tick();
  assert.equal(!!button('Send').disabled, true, 'still empty');
  read = {ok: true, rows: [ROW, {...permit, value: 'B permit'}], saved: [], open: []};
  formReport({id: 'other', filled: [{label: 'Work permit'}], left: 0}); await tick();
  assert.doesNotMatch(body(), /B permit/, 'another form’s report reads nothing');
  formReport({id: 'f', filled: [{label: 'Email'}, {label: 'Work permit'}], left: 0}); await tick();
  assert.match(body(), /Work permit.*Changed since you read it.*B permit/);
  assert.equal(body().match(/Changed since you read it/g).length, 1, 'only the one that changed');
  assert.equal(!!button('Send').disabled, false);
});

test('A142: the mark is not lost when another read overtakes, or when the page does not answer once', async t => {
  t.after(closeLive);
  const waits = [], landed = known.reviewRead;
  read = {ok: true, rows: [ROW], saved: [], open: []};
  renderLive(itemOf('g'), {}); await tick();
  known.reviewRead = () => new Promise(done => waits.push(done));
  t.after(() => { known.reviewRead = landed; });
  const other = {ok: true, rows: [{...ROW, value: 'b@example.test'}], saved: [], open: []};
  formReport({id: 'g', filled: [{label: 'Email'}], left: 1});
  formReport({id: 'g', filled: [{label: 'Email'}], left: 0});
  waits[0](other); await tick();
  waits[1]({ok: false}); await tick();
  assert.equal(!!button('Send').disabled, true, 'a page that did not answer is not sent');
  formReport({id: 'g', filled: [{label: 'Email'}], left: 0});
  assert.equal(waits.length, 3, 'the next report asks again');
  waits[2](other); await tick();
  assert.match(body(), /Changed since you read it.*b@example\.test/);
});

test('A293: while a form is filled again its page is not read as its answers, and the same answers come back without a mark', async t => {
  t.after(closeLive);
  let reads = 0;
  const landed = known.reviewRead, item = itemOf('again');
  known.reviewRead = async () => { reads += 1; return read; };
  t.after(() => { known.reviewRead = landed; });
  read = {ok: true, rows: [ROW], saved: [], open: []};
  renderLive(item, {}); await tick();
  const before = reads;
  read = {ok: true, rows: [{...ROW, id: 'page:new', value: ''}], saved: [], open: ['Email']};
  renderLive({...item, background: {...item.background, state: 'filling', restored: true}}, {}); await tick();
  formReport({id: 'again', left: 1, missing: ['Email']}); await tick();
  assert.equal(reads, before, 'an empty form is not read');
  read = {ok: true, rows: [{...ROW, id: 'page:new'}], saved: [], open: []};
  formReport({id: 'again', left: 0, filled: ['Email']}); await tick();
  renderLive(item, {}); await tick();
  assert.match(body(), /a@example.test/);
  assert.doesNotMatch(body(), /Changed since you read it/);
  assert.equal(!!button('Send').disabled, false);
});
