// The app's connection to a form our server keeps open (lib/held-form.js, server-form-answer.js), with a stand-in site and socket and a clock the test moves: it comes back by itself, says why a form is over, and never sends twice.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {heldAnswer, nextOf, pressOf} from '../../../lib/server-form-answer.js';
import {createHeldForms, WAITS} from '../../../lib/held-form.js';

const HELD = {ok: true, form: {held: true, until: '2026-12-23T17:15:00Z'}, press: {state: 'idle', reason: ''}};
const settle = async () => { for (let i = 0; i < 8; i += 1) await null; };
function bench(answers = []) {
  const told = [], sent = [], sockets = [], timers = [];
  let refuse = false;
  const forms = createHeldForms({
    ask: async () => (answers.length ? answers.shift() : HELD),
    connect: async (job, on) => { if (refuse) throw new Error('no'); const socket = {on, closed: false, send: given => sent.push(given), close() { socket.closed = true; }}; sockets.push(socket); return socket; },
    tell: (job, event) => told.push(event), setTimer: (work, ms) => timers.push({work, ms}), clearTimer: () => {},
  });
  return {forms, told, sent, sockets, timers, answers, refuse: on => { refuse = on; }, last: () => told.filter(each => each.kind === 'state').at(-1), next: async () => { const timer = timers.shift(); timer.work(); await settle(); return timer.ms; }};
}

test('a held form opens, and its pictures reach the window as they came', async () => {
  const b = bench();
  await b.forms.open('a');
  assert.deepEqual([b.last().link, b.last().next, b.last().form.until], ['open', 'send', Date.parse('2026-12-23T17:15:00Z')]);
  b.sockets[0].on.message({kind: 'frame', data: 'x'});
  assert.deepEqual(b.told.at(-1), {kind: 'frame', data: 'x'});
});

test('a dropped connection comes back by itself, asking the site first, with longer waits', async () => {
  const b = bench();
  await b.forms.open('a');
  b.sockets[0].on.closed();
  assert.equal(b.last().link, 'offline');
  b.answers.push({ok: false}, {ok: false, status: 503});
  assert.deepEqual([await b.next(), await b.next(), await b.next()], WAITS.slice(0, 3));
  assert.deepEqual([b.last().link, b.sockets.length], ['open', 2]);
  b.sockets[0].on.message({kind: 'frame', data: 'old'});
  assert.notEqual(b.told.at(-1).data, 'old', 'the old connection is not heard any more');
});

test('a form that ended meanwhile says why and is not tried again', async () => {
  for (const ended of ['hold_over', 'consent_withdrawn', 'server_stopped', 'not_held', 'a word from later']) {
    const b = bench();
    await b.forms.open('a');
    b.answers.push({ok: true, form: {held: false, ended}, press: null});
    b.sockets[0].on.closed();
    await b.next();
    assert.deepEqual([b.last().link, b.last().form.ended, b.timers.length], ['ended', ended === 'a word from later' ? 'not_held' : ended, 0]);
    assert.equal((await b.forms.send('a')).ok, false);
  }
});

test('Send is one message: a second press, a drop or a new connection never repeats it', async () => {
  const b = bench();
  await b.forms.open('a');
  assert.deepEqual([await b.forms.send('a'), await b.forms.send('a')], [{ok: true}, {ok: false, why: 'busy'}]);
  assert.equal(b.forms.input('a', {t: 'mouse', type: 'mousePressed'}), false, 'the page is not touched while a Send is at work');
  b.sockets[0].on.closed();
  assert.deepEqual(await b.forms.send('a'), {ok: false, why: 'offline'});
  b.answers.push({...HELD, press: {state: 'sent', reason: 'no_answer'}});
  await b.next();
  assert.deepEqual([b.last().next, (await b.forms.send('a')).ok], ['ask', false]);
  assert.deepEqual(b.sent, [{t: 'send'}]);
  assert.equal(b.forms.input('a', {t: 'mouse', type: 'mousePressed'}), true, 'a check the site shows after the Send can be solved');
  assert.equal(b.forms.input('a', {t: 'send'}), false, 'a Send never comes in as the person\'s hands');
});

test('after a press that did not count, the person may press Send again', async () => {
  const b = bench();
  await b.forms.open('a');
  await b.forms.send('a');
  b.sockets[0].on.message({kind: 'press', state: 'asking'});
  assert.equal(b.last().next, 'wait');
  b.sockets[0].on.message({kind: 'press', state: 'idle', reason: 'reserve_failed'});
  assert.equal((await b.forms.send('a')).ok, true);
  assert.equal(b.sent.length, 2);
});

test('a Send that was not taken: the site is asked why, so a pause for everyone is told, and gone once it is over', async () => {
  const b = bench(), refused = async paused => { b.answers.push({...HELD, form: {...HELD.form, ...(paused ? {paused} : {})}}); b.sockets[0].on.message({kind: 'press', state: 'idle', reason: 'reserve_failed'}); await settle(); return [b.last().form.paused, b.last().next]; };
  await b.forms.open('a');
  assert.deepEqual([await refused(true), await refused(false)], [[true, 'send'], [undefined, 'send']]);
});

test('closing the view ends its connection, also one still on its way', async () => {
  const b = bench();
  const opening = b.forms.open('a');
  b.forms.close('a');
  await opening;
  assert.equal(b.sockets.length, 0);
  await b.forms.open('a');
  b.forms.close('a');
  assert.deepEqual([b.sockets[0].closed, b.forms.state('a')], [true, null]);
  b.sockets[0].on.closed();
  assert.equal(b.timers.length, 0);
});

test('a connection that cannot open is tried again', async () => {
  const b = bench();
  b.refuse(true);
  await b.forms.open('a');
  assert.deepEqual([b.last().link, b.timers.length], ['offline', 1]);
});

test('each answer has one next step, and "sent" needs the confirmation', () => {
  const next = (state, reason = '', confirmed = false) => nextOf(pressOf({state, reason, confirmed}));
  assert.deepEqual(['', 'not_a_button', 'not_pressed', 'reserve_failed', 'not_taken'].map(each => next('idle', each)), Array(5).fill('send'));
  assert.deepEqual(['other_host', 'other_page', 'send_not_allowed_here', 'ceiling', 'no_submit', 'a word from later'].map(each => next('idle', each)), Array(6).fill('here'));
  assert.deepEqual([next('asking'), next('sent'), next('sent', 'answered'), next('sent', 'no_answer'), next('sent', 'answered', true), next('sent', 'moved_on'), next('sent', 'form_open')], ['wait', 'wait', 'ask', 'ask', 'sent', 'moved', 'form']);
  assert.deepEqual([next('refused', 'blocked_status'), next('refused', 'attempt_already_reserved'), next('a state from later', '', true)], ['refused', 'ask', 'ask']);
  assert.equal(heldAnswer({form: {held: 'yes'}}).form.ended, 'not_held', 'only the word true holds a form');
});
