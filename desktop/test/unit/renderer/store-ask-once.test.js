// Guard: privacy — a server-store question opens only with Always on on, when the app says one is due, and never over another window (renderer/store-ask-once.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {offerStore} = await import('../../../renderer/store-ask-once.js');

function rig({dues = [{question: 'copy'}], said = true, busy = false} = {}) {
  const did = [];
  let offered = null;
  const given = {
    pilot: {storeAskDue: async () => dues.shift() || null, storeAskShown: async question => { did.push(`shown ${question.question}`); }},
    slot: {offer: offer => { offered = offer; }, follow: offer => { offered = {...offer, followed: true}; }}, busy: () => busy,
    copy: async () => { did.push('copy window'); return said; }, phone: async id => { did.push(`phone window ${id}`); },
  };
  return {did, given, open: async () => { const shown = offered ? await offered.open() : null; await new Promise(done => setTimeout(done, 0)); return shown; }, offered: () => offered};
}

test('Always on off, or nothing due: nothing is offered', async () => {
  for (const [on, dues] of [[false, [{question: 'copy'}]], [true, []]]) {
    const w = rig({dues});
    await offerStore(on, w.given);
    assert.equal(w.offered(), null);
  }
});

test('never over another window: it stays unasked', async () => {
  const w = rig({busy: true});
  await offerStore(true, w.given);
  assert.equal(await w.open(), false);
  assert.deepEqual(w.did, []);
});

test('the copy, and after a yes the phone; after a no, nothing more', async () => {
  for (const [said, did] of [[true, ['shown copy', 'copy window', 'phone window p1', 'shown phone']], [false, ['shown copy', 'copy window']]]) {
    const w = rig({said, dues: [{question: 'copy'}, {question: 'phone', id: 'p1'}]});
    await offerStore(true, w.given);
    await w.open();
    assert.deepEqual(w.did, did);
  }
});

test('right after the person turns Always on on it follows their press; at start it waits for the slot', async () => {
  for (const pressed of [true, false]) {
    const w = rig();
    await offerStore(true, {...w.given, pressed});
    assert.equal(!!w.offered().followed, pressed);
  }
});

test('an Allow that did not arrive is said, and the phone question stays due', async () => {
  const w = rig({dues: [{question: 'phone', id: 'p1'}]});
  await offerStore(true, {...w.given, phone: async () => 'failed', say: async () => { w.did.push('said'); }});
  await w.open();
  assert.deepEqual(w.did, ['said']);
});

// Why (1 Jan 2027): an "Allow" that did not arrive is asked again, and no more than once in one run of the app.
test('a phone question whose "Allow" was not kept is not opened again this run, and is not kept as asked', async () => {
  const tried = new Set();
  for (const [round, did] of [[1, ['phone window p1', 'said']], [2, []]]) {
    const w = rig({dues: [{question: 'phone', id: 'p1'}]});
    await offerStore(true, {...w.given, tried, phone: async id => { w.did.push(`phone window ${id}`); return 'failed'; }, say: async () => { w.did.push('said'); }});
    await w.open();
    assert.deepEqual(w.did, did, `offer ${round}`);
  }
});
