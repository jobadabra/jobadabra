// The site confirmed the person's Send: the card says so at once, whatever the store takes, and nothing older takes it back. After a restart the person's form does not wait for the others.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createOutcome} from '../../../lib/background-outcome.js';
import {savedAgain} from '../../../lib/saved-again.js';

const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const url = n => `https://jobs.example.test/${n}`;
const run = (n, more = {}) => ({session: `s${n}`, mode: 'fill', state: 'submitting', attempt: 'a1', submittedAt: 5, queuedAt: 1, owner: 'o1', manualOverride: false, ...more});
function world(states, {receipt} = {}) {
  const records = new Map(states.map(state => [state.session, {id: state.session, url: url(state.session.slice(1)), startedAt: '2026-12-21T13:00:00Z', background: {mode: state.mode, state: state.state}}]));
  const stored = new Map(states.map(state => [url(state.session.slice(1)), state])), claims = [], wakes = [];
  let front = '';
  const store = {read: async at => stored.get(at), receipt, humanReceipt: receipt, front: at => { front = at; }, isFront: at => at === front,
    claim: async at => { claims.push(at); const next = {...stored.get(at), state: 'preflight', owner: 'o1'}; stored.set(at, next); return {ok: true, state: next}; }};
  const controller = createBackgroundApplyController({}, {store, started: 0, log: () => {}, config: () => ({}), token: () => 'fictional', port: 1, now: () => 100, notify: () => {},
    browser: {start: async () => ({owner: 'o1'}), wake: async () => { wakes.push(1); return true; }, pageSocket: async () => 'ws://127.0.0.1:9/x'},
    keeper: {settle: () => {}, has: () => true, launch: async job => job, sweep: () => {}},
    terminals: {list: () => [...records.values()], record: id => records.get(id) || null, report: () => {}, byUrl: () => null}});
  return {controller, records, stored, claims, wakes, card: n => records.get(`s${n}`).background};
}

test('a confirmed Send is on the card before the store has saved it', async () => {
  let saved; const w = world([run(1)], {receipt: () => new Promise(done => { saved = done; })});
  await w.controller.handle({action: 'poll', owner: 'o1'});
  const outcome = w.controller.outcome({session: 's1', owner: 'o1', attempt: 'a1'}, true);
  await flush();
  assert.equal(w.card(1).state, 'receipt_confirmed');
  await w.controller.handle({action: 'poll', owner: 'o1'});
  assert.equal(w.card(1).state, 'receipt_confirmed', 'a poll beside the save does not take it back');
  saved(run(1, {state: 'receipt_confirmed', receiptAt: 9}));
  assert.deepEqual(await outcome, {ok: true});
});

test('a press this app does not know of is never shown as sent, and a store that knows of none takes it back', async () => {
  const w = world([run(1)], {receipt: async () => ({ok: false})});
  await w.controller.handle({action: 'poll', owner: 'o1'});
  assert.deepEqual(await w.controller.outcome({session: 's1', owner: 'o1', attempt: 'another'}, true), {ok: false});
  assert.notEqual(w.card(1).state, 'receipt_confirmed');
  assert.deepEqual(await w.controller.outcome({session: 's1', owner: 'o1', attempt: 'a1'}, true), {ok: false});
  assert.equal(w.card(1).state, 'submitting');
});

test('a store that stays down: the card stays confirmed, and the app saves it later by itself', async () => {
  const cards = [], latest = new Map([['s1', run(1)]]), item = {id: 's1', url: url(1)}, mails = [];
  let down = true, writes = 0;
  const receipt = async () => { writes++; if (down) throw new Error('Notion is down'); return run(1, {state: 'receipt_confirmed'}); };
  const {outcome, settleReceipts} = createOutcome({store: {receipt}, latest, cache: (_item, state) => cards.push(state.state), itemFor: () => item, owner: async () => 'o1', sent: () => mails.push(1), log: () => {}, now: () => 9, wait: async () => {}});
  assert.deepEqual(await outcome({session: 's1', owner: 'o1', attempt: 'a1'}, true), {ok: true});
  assert.deepEqual([cards, writes, mails.length], [['receipt_confirmed'], 3, 0]);
  await settleReceipts();
  down = false;
  await settleReceipts(); await settleReceipts();
  assert.deepEqual([cards, writes, mails.length], [['receipt_confirmed', 'receipt_confirmed'], 5, 1], 'saved once, then left alone');
});

test('a later save the store refuses shows the store\'s state again; one it takes tells the person although the session is gone', async () => {
  for (const [answer, open, cards, mails] of [[{ok: false}, true, ['receipt_confirmed', 'submitting'], 0], [run(1, {state: 'receipt_confirmed'}), false, ['receipt_confirmed'], 1]]) {
    const seen = [], sent = [], item = {id: 's1', url: url(1), title: 'Analyst'}, latest = new Map([['s1', run(1)]]);
    let down = true, there = true;
    const receipt = async () => { if (down) throw new Error('Notion is down'); return answer; };
    const {outcome, settleReceipts} = createOutcome({store: {receipt}, latest, cache: (_item, state) => { seen.push(state.state); latest.set('s1', state); }, itemFor: () => (there ? item : null), owner: async () => 'o1', sent: job => sent.push(job.title), log: () => {}, now: () => 9, wait: async () => {}});
    await outcome({session: 's1', owner: 'o1', attempt: 'a1'}, true);
    down = false; there = open;   // marking the job Applied ends its session
    await settleReceipts();
    assert.deepEqual([seen, sent.length, !!latest.get('s1').unsaved], [cards, mails, !open]);
  }
});

test('a write of the confirmation is asked again, and only so often', async () => {
  const waits = [], wait = async ms => { waits.push(ms); };
  let tries = 0;
  assert.equal(await savedAgain(async () => { if (tries++ < 1) throw new Error('busy'); return 'saved'; }, {wait}), 'saved');
  assert.deepEqual(waits, [2000]);
  await assert.rejects(savedAgain(async () => { throw new Error('busy'); }, {wait}), /busy/);
  assert.deepEqual(waits, [2000, 2000, 8000]);
  assert.deepEqual(await savedAgain(async () => ({ok: false}), {wait, took: answer => answer.ok}), {ok: false}, 'a refusal is told after the last try');
});

test('after a restart two forms open at a time, the one the person is at besides them', async () => {
  const w = world([1, 2, 3, 4, 5].map(n => run(n, {state: 'queued', attempt: '', submittedAt: 0, owner: '', restoredAt: 50})));
  await w.controller.page('s5');   // the person looks at the last one
  const first = await w.controller.handle({action: 'poll', owner: 'o1'});
  assert.deepEqual(w.claims, [url(1), url(2), url(5)]);
  assert.equal(first.jobs.length, 3);
  assert.equal(w.card(3).waitsForSlot, true);
  await w.controller.page('s4');   // they look at another one while three fill
  await w.controller.handle({action: 'poll', owner: 'o1'});
  assert.deepEqual(w.claims.includes(url(4)), false, 'opening one after another never brings all of them back at once');
});
