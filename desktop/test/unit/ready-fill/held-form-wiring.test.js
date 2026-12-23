// A held form through the live view's own calls (lib/held-form-wiring.js in lib/live-view-handlers.js): the session is asked for by the site's job id, its Send goes to our server only, and with the feature off nothing changes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {heldFormsFor, stepOf} from '../../../lib/held-form-wiring.js';
import {registerLiveViewHandlers} from '../../../lib/live-view-handlers.js';

function setup({on = true, written = true} = {}) {
  const handles = new Map(), told = [], asked = [], given = [], local = [], noted = [];
  const event = {sender: {id: 'window'}};
  let heard = null, closed = 0;
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: (channel, payload) => told.push(payload), dialog: {},
    page: async id => { local.push(id); return null; },
    served: tell => heldFormsFor({}, {tell, log() {}, on: () => on, note: async (session, step) => { noted.push([session, step, given.length]); return written; }, code: session => (session === 's1' ? 'job-1' : ''),
      ask: async (_, job) => { asked.push(job); return {ok: true, form: {held: true}, press: {state: 'idle'}}; },
      socket: async (_, job, listeners) => { heard = listeners; return {send: message => given.push([job, message]), close: () => { closed += 1; }}; }})});
  return {told, noted, asked, given, local, heard: () => heard, closed: () => closed, call: (name, ...args) => handles.get(name)(event, ...args)};
}

test('a held form opens, takes the person\'s hands and is sent, all on our server', async () => {
  const s = setup();
  assert.deepEqual(await s.call('liveOpen', 's1'), {ok: true});
  s.heard().message({kind: 'frame', data: 'x'});
  assert.deepEqual(s.told.at(-1), {session: 's1', message: {kind: 'frame', data: 'x'}});
  await s.call('liveInput', 's1', {t: 'key', key: 'a'});
  assert.deepEqual(await s.call('liveSubmit', 's1'), {ok: true});
  assert.equal((await s.call('liveSubmit', 's1')).ok, false, 'a second press sends nothing');
  assert.deepEqual([s.asked, s.given, s.local], [['job-1'], [['job-1', {t: 'key', key: 'a'}], ['job-1', {t: 'send'}]], []]);
  await s.call('liveClose', 's1');
  assert.equal(s.closed(), 1);
});

test('off, or for an application of this computer, the live view stays the local one', async () => {
  for (const [s, session] of [[setup({on: false}), 's1'], [setup(), 's2']]) {
    assert.equal((await s.call('liveOpen', session)).closed, true);
    await s.call('liveSubmit', session);
    assert.deepEqual([s.asked, s.given, s.local[0]], [[], [], session]);
  }
});

test('a press is in the store before it leaves, and does not leave when it cannot be written', async () => {
  const s = setup(), down = setup({written: false});
  await s.call('liveOpen', 's1'); await s.call('liveSubmit', 's1');
  assert.deepEqual(s.noted, [['s1', 'press', 0]], 'written while nothing had left');
  s.heard().message({kind: 'press', state: 'sent', confirmed: true, at: 5});
  assert.deepEqual(s.noted.at(-1).slice(0, 2), ['s1', 'sent']);
  await down.call('liveOpen', 's1');
  assert.deepEqual(await down.call('liveSubmit', 's1'), {ok: false, why: 'not_written'});
  assert.deepEqual(down.given, []);
  assert.equal(down.told.at(-1).message.next, 'send', 'Send can be pressed again');
});

test('a connection lost while the press is written sends nothing and takes the press back', async () => {
  const s = setup();
  await s.call('liveOpen', 's1');
  const sent = s.call('liveSubmit', 's1');
  s.heard().closed();
  assert.equal((await sent).ok, false);
  assert.deepEqual([s.given, s.noted.map(each => each[1])], [[], ['press', 'back']]);
  await s.call('liveClose', 's1');
});

test('only the site\'s own word takes a press back', () => {
  const step = (link, next, press) => stepOf({link, next, press: {state: 'idle', reason: '', ...press}});
  assert.equal(step('open', 'send'), '');
  assert.equal(step('open', 'wait'), '', 'our Send is on its way');
  assert.equal(step('open', 'send', {reason: 'not_pressed'}), 'back');
  assert.equal(step('open', 'here', {state: 'refused', reason: 'other_host'}), 'back');
  for (const next of ['moved', 'form']) assert.equal(step('ended', next, {state: 'sent', reason: 'x'}), next, 'what the page was is written too');
  assert.equal(step('ended', 'send'), 'back');
  assert.equal(step('ended', 'send', {untold: true}), '', 'a site that said nothing of a press proves nothing');
  for (const [next, press] of [['wait', {state: 'asking'}], ['ask', {state: 'sent', reason: 'no_answer'}], ['refused', {state: 'refused', reason: 'blocked_status'}]]) assert.equal(step('open', next, press), 'press');
});

test('in its own window the picture goes there, its state to the drawer as well', async () => {
  const handles = new Map(), drawer = [], own = [], page = {isDestroyed: () => false, send: (channel, payload) => own.push(payload.message.kind)};
  let say = null;
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: (channel, payload) => drawer.push(payload.message.kind), dialog: {}, page: async () => null,
    liveWindow: {owns: sender => sender === page}, served: tell => { say = tell; return {has: () => true, open: async () => {}, close() {}}; }});
  await handles.get('liveOpen')({sender: page}, 's1');
  for (const kind of ['state', 'needs', 'frame']) say('s1', {kind});
  assert.deepEqual([own, drawer], [['state', 'needs', 'frame'], ['state', 'needs']]);
});
