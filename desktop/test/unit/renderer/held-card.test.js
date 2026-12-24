// The drawer's card of a form our server keeps open (renderer/held-card.js): each state of the approved pictures has its words and one next step, "Sent" needs a confirmation, and nothing starts again while the form can go on.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {heldCard} from '../../../renderer/held-card.js';
import {heldAnswer, nextOf} from '../../../lib/server-form-answer.js';
import {messages} from '../../../i18n/catalogs/pages/held-form.js';

const SAVED = {reason: 'filled_on_server', kept: true, server: {saved: true}}, FULL = {left: []}, ONE = {left: [{label: 'Notice period'}]};
const card = (link, {form = {held: true}, press = {state: 'idle'}, facts = null, background = SAVED} = {}) => { const got = heldAnswer({form, press}); return heldCard({link, ...got, next: nextOf(got.press)}, {facts, background}); };
const says = one => [one.title, one.row.join()];

test('before and while it is open: one next step each', () => {
  assert.deepEqual(says(card('closed')), ['Ready to send', 'heldOpen']);
  assert.match(card('closed', {form: {held: true, until: Date.parse('2026-12-29T16:15:00Z')}}).note, /^Open on our servers until /);
  assert.deepEqual(says(card('closed', {background: {reason: 'server_needs_you', server: {why: 'check'}}})), ['Solve the check that you are human', 'heldOpen']);
  assert.deepEqual(says(card('connecting')), ['Reopening your filled form', '']);
  assert.deepEqual(says(card('open')), ['Reopening your filled form', ''], 'no Send before the page said what it needs');
  assert.deepEqual(says(card('open', {facts: FULL})), ['Ready to send', 'heldSend']);
  assert.deepEqual(says(card('open', {facts: ONE})), ['1 question left', 'heldFinish']);
  assert.deepEqual(says(card('open', {facts: FULL, form: {held: true, check: true}})), ['Solve the check that you are human', 'heldCheck']);
  assert.deepEqual(says(card('offline')), ['No connection', '']);
});

test('after the press: "Sent" only once confirmed, else the person is asked', () => {
  const after = (state, reason = '', confirmed = false) => says(card('open', {facts: FULL, press: {state, reason, confirmed, at: 1}}));
  assert.deepEqual(after('asking'), ['Sending your application', 'heldBusy']);
  assert.deepEqual(after('sent'), ['Sending your application', 'heldBusy']);
  for (const reason of ['answered', 'no_answer']) assert.deepEqual(after('sent', reason), ['Submission needs verification', 'unsure']);
  assert.deepEqual(after('sent', 'answered', true), ['Sent', '']);
  assert.deepEqual(after('sent', 'moved_on'), ['Not confirmed yet', 'unsure']);
  assert.deepEqual(after('sent', 'form_open'), ['The site still asks something', 'unsure']);
  for (const reason of ['no_answer', 'moved_on', 'form_open']) assert.deepEqual(says(card('open', {facts: FULL, form: {held: true, check: true}, press: {state: 'sent', reason}})), ['Solve the check that you are human', 'heldCheck'], 'a standing check is all the card shows');
  assert.deepEqual(after('refused', 'attempt_already_reserved'), ['Submission needs verification', 'unsure']);
  assert.deepEqual(after('refused', 'blocked_status'), ['The site did not accept this application', 'heldLook']);
  assert.deepEqual(says(card('ended', {form: {held: false, ended: 'hold_over'}, press: {state: 'sent', reason: 'no_answer'}})), ['Submission needs verification', 'unsure'], 'a form that ended after its press still asks');
});

test('a press that sent nothing says so, and can be made again', () => {
  const refused = reason => { const one = card('open', {facts: FULL, press: {state: 'idle', reason}}); return [one.title, one.note, one.row.join()]; };
  for (const reason of ['not_a_button', 'not_pressed']) assert.deepEqual(refused(reason), ['Nothing was sent yet', 'Press Send again.', 'heldSend']);
  assert.deepEqual(refused('reserve_failed'), ['Nothing was sent yet', 'Our server did not answer. Press Send again.', 'heldSend']);
  assert.equal(refused('not_taken')[0], 'The site still asks something');
  const paused = card('open', {facts: FULL, form: {held: true, paused: true}, press: {state: 'idle', reason: 'reserve_failed'}});
  assert.deepEqual([paused.title, paused.note, paused.row.join()], ['Sending is paused', 'Your form is safe and nothing was sent. Try again later.', 'heldSend']);
});

test('once our server is not the way on, Continue goes on from the saved answers', () => {
  for (const reason of ['other_host', 'other_page', 'send_not_allowed_here', 'ceiling', 'no_submit']) assert.deepEqual(says(card('open', {facts: FULL, press: {state: 'idle', reason}})), ['This form can’t be sent from our servers', 'fillAgain']);
  const over = ended => says(card('ended', {form: {held: false, ended}}));
  assert.deepEqual(['hold_over', 'consent_withdrawn', 'server_stopped', 'not_held'].map(over), [['Filled on our servers. Only Send is left', 'fillAgain'], ['You turned off applying on our servers', 'fillAgain'],
    ['Our servers stopped. This form needs you', 'fillAgain'], ['This form is no longer open on our servers', 'fillAgain']]);
  assert.deepEqual(card('ended', {form: {held: false}, background: {reason: 'filled_on_server'}}).row, ['openBrowser'], 'nothing saved here: never promised');
});

test('the words exist in all seven languages', () => {
  const keys = Object.keys(messages.en);
  assert.equal(Object.keys(messages).length, 7);
  for (const words of Object.values(messages)) assert.deepEqual(keys.filter(key => !words[key]), []);
});
