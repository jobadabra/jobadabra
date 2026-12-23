// Guard: data, privacy — our server's copy of a filled form goes only once this computer has it, the application was sent, or the person cancelled it (lib/held-copy.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ASK_MS, createHeldCopies, endOf} from '../../../lib/held-copy.js';

const NOW = Date.parse('2026-12-29T16:00:00Z'), LATER = NOW + 6 * 24 * 60 * 60 * 1000, WAITS = ['filled_on_server', 'server_needs_you'];
const over = {ok: true, form: {held: false, ended: 'hold_over', copyUntil: LATER}, press: {state: 'idle'}};
function rig({end = 'open', form = over, saved = false, page = {ok: true}, keeps = true, on = true, hears = true} = {}) {
  const r = {end, form, saved, page, keeps, hears, told: [], asked: 0, taken: 0, now: NOW};
  const site = {heldFormsOn: () => on, heldForm: async () => { r.asked += 1; return r.form; }, handoff: async () => r.page, heldDone: async (_s, job, done) => { r.told.push(`${job} ${done}`); return {ok: r.hears}; }};
  const side = {servedEnd: async () => r.end, savedHere: () => r.saved, keepAgain: async () => { r.taken += 1; return r.keeps; }};
  r.copies = createHeldCopies({storage: {}, site, side, waits: WAITS, now: () => r.now});
  r.entry = {state: 'filled', until: NOW - 1, jobs: [{code: 'a1', url: 'https://example.test/a', session: 's1'}]};
  r.look = async options => { r.entry = await r.copies.look(r.entry, options); return r; };
  return r;
}

test('the hold is over: the page is brought here first, then the site may delete its copy, told once', async () => {
  const r = await rig().look();
  assert.deepEqual([r.taken, r.told], [1, ['a1 kept']]);
  r.now += ASK_MS;
  await r.look({all: true});
  assert.deepEqual([r.told.length, r.asked], [1, 1]);
});

test('nothing is told while the form is still open there, could not be saved here, or a press waits for the person', async () => {
  for (const given of [{form: {ok: true, form: {held: true}, press: {state: 'idle'}}}, {keeps: false}, {page: {ok: false}}, {form: {ok: false}}, {end: 'unsure'}, {end: ''}, {end: 'here'}, {end: 'notSent'},
    {form: {...over, press: {state: 'sent', reason: 'no_answer'}}}, {form: {...over, press: {state: 'asking'}}}, {form: {...over, press: {state: 'refused', reason: 'a new word'}}}])
    assert.deepEqual((await rig(given).look()).told, [], JSON.stringify(given));
});

test('a copy that could not be fetched yet keeps the card for as long as the site keeps it', async () => {
  assert.equal((await rig({page: {ok: false}}).look()).entry.until, LATER);
  assert.equal((await rig().look()).entry.until, NOW - 1, 'here already: this computer\'s own copy counts');
});

test('sent and cancelled are told without asking about the form, again every 15 minutes until the site heard it', async () => {
  for (const end of ['sent', 'cancelled']) {
    const r = await rig({end, hears: false}).look();
    await r.look();
    assert.equal(r.told.length, 1, 'not every minute while the site cannot be reached');
    r.hears = true; r.now += ASK_MS;
    await r.look(); await r.look();
    assert.deepEqual([r.told, r.asked], [[`a1 ${end}`, `a1 ${end}`], 0]);
  }
});

test('one form is asked about every 15 minutes, at once when the person is back, and never while this is off', async () => {
  const r = await rig({form: {ok: true, form: {held: true}, press: {state: 'idle'}}}).look(), same = r.entry;
  await r.look();
  assert.equal(r.asked, 1);
  assert.equal(r.entry, same, 'nothing new: nothing is written');
  await r.look({all: true}); r.now += ASK_MS; await r.look();
  assert.equal(r.asked, 3);
  const off = await rig({on: false, end: 'cancelled'}).look();
  assert.deepEqual([off.asked, off.told], [0, []]);
});

test('where a form stands is read from the store; what cannot be told from it ends nothing', () => {
  const at = (state, listed = true, outcome = '') => endOf({state: state && {session: 's1', ...state}, listed, outcome}, 's1', WAITS);
  assert.equal(at({state: 'needs_user_handoff', reason: 'filled_on_server'}), 'open');
  assert.equal(at({state: 'needs_user_handoff', reason: 'incomplete'}), 'here');
  assert.equal(at({state: 'receipt_confirmed'}), 'sent');
  assert.equal(at({state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}), 'unsure');
  assert.equal(at({state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, false), 'sent', '"Yes, it was sent" took it off the list');
  assert.equal(at({state: 'needs_user_handoff', reason: 'not_sent'}, false), 'notSent');
  assert.equal(at({state: 'needs_user_handoff', reason: 'cancelled'}, false), 'cancelled');
  assert.equal(at(null, false), 'cancelled');
  assert.equal(at(null, true), '', 'still listed with no record: not a Cancel');
});
